import { NextRequest } from "next/server";
import { dispatchTracksWorkflow, isConfigured } from "@/lib/github";
import { originAllowed } from "@/lib/origin";
import { checkRefreshAttempt, clientIp, wrongKeyDelay } from "@/lib/refreshAuth";
import { TOO_MANY_ATTEMPTS_CODE, tooManyAttemptsMessage } from "@/lib/refreshPrompt";
import { parsePausedBody, pausedInput } from "@/lib/tracks";
import { getPausedRoles } from "@/lib/tracksServer";
import { REFRESH_DISABLED_MESSAGE, REFRESH_TOKEN_HEADER, type TracksAccepted } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Which role tracks are paused. Public: every visitor's page needs it to hide
 * the paused gates. `fresh` (the owner checking a change landed) is only
 * honoured with the refresh key, like /api/jobs.
 */
export async function GET(request: NextRequest) {
  const freshAsked = request.nextUrl.searchParams.has("fresh");
  const fresh =
    freshAsked &&
    checkRefreshAttempt(request.headers.get(REFRESH_TOKEN_HEADER), clientIp(request.headers)).access === "ok";

  const tracks = await getPausedRoles({ fresh });
  return Response.json(tracks, {
    headers: {
      "Cache-Control": freshAsked ? "private, no-store" : "public, s-maxage=30, stale-while-revalidate=60",
    },
  });
}

/**
 * The owner's hidden switch: save which tracks are paused. Guarded exactly
 * like POST /api/refresh (same origin, the refresh password, the same
 * wrong-password lockout). Dispatches tracks.yml, which writes tracks.json on
 * the data branch in about a minute.
 */
export async function POST(request: NextRequest) {
  if (!originAllowed(request)) {
    return Response.json({ error: "Blocked origin" }, { status: 403 });
  }

  const given = request.headers.get(REFRESH_TOKEN_HEADER);
  const result = checkRefreshAttempt(given, clientIp(request.headers));
  if (result.access === "disabled") {
    return Response.json({ error: REFRESH_DISABLED_MESSAGE, code: "refresh_disabled" }, { status: 503 });
  }
  if (result.access === "locked") {
    return Response.json(
      { error: tooManyAttemptsMessage(result.minutesLeft), code: TOO_MANY_ATTEMPTS_CODE, minutesLeft: result.minutesLeft },
      { status: 429, headers: { "Retry-After": String(result.minutesLeft * 60) } },
    );
  }
  if (result.access === "invalid") {
    await wrongKeyDelay();
    return Response.json({ error: given ? "Wrong password." : "A password is required." }, { status: 401 });
  }

  let paused;
  try {
    paused = parsePausedBody(await request.json());
  } catch {
    paused = null;
  }
  if (!paused) {
    return Response.json({ error: "Send { paused: [role slugs] }." }, { status: 400 });
  }

  if (!isConfigured()) {
    return Response.json({ error: "This deployment is not connected to GitHub." }, { status: 503 });
  }

  const dispatchedAt = new Date().toISOString();
  const dispatch = await dispatchTracksWorkflow(pausedInput(paused));
  if (!dispatch.ok) {
    return Response.json(
      { error: "Could not save the switch.", status: dispatch.status, detail: dispatch.detail },
      { status: 502 },
    );
  }

  const body: TracksAccepted = { ok: true, paused, dispatchedAt };
  return Response.json(body, { status: 202 });
}
