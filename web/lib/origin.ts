import type { NextRequest } from "next/server";

/**
 * Same-origin guard for the owner's POST routes (/api/refresh, /api/tracks).
 * The password is the access control; this only stops another site's page
 * from using a password the owner's browser remembers.
 */
function hostOf(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    return new URL(value.includes("://") ? value : `https://${value}`).hostname;
  } catch {
    return null;
  }
}

/**
 * Same-origin (CSRF) check. A browser always sends Origin on a cross-site
 * POST and a page cannot forge it, so a page on another site cannot use the
 * owner's remembered key. Only this deployment's own hosts are accepted; the
 * old blanket `*.vercel.app` rule let any Vercel-hosted page trigger a scrape.
 * A script can set Origin and Host to anything, so this is not access control:
 * the refresh key is (see checkRefreshKey).
 */
export function originAllowed(request: NextRequest): boolean {
  const host = hostOf(request.headers.get("origin"));
  if (!host) return false;
  if (process.env.NODE_ENV !== "production" && (host === "localhost" || host === "127.0.0.1")) {
    return true;
  }

  const allowed = [
    hostOf(request.headers.get("x-forwarded-host") ?? request.headers.get("host")),
    hostOf(process.env.NEXT_PUBLIC_SITE_URL),
    hostOf(process.env.VERCEL_URL),
    hostOf(process.env.VERCEL_BRANCH_URL),
    hostOf(process.env.VERCEL_PROJECT_PRODUCTION_URL),
  ];
  return allowed.includes(host);
}
