"use client";

/*
 * The Communications track's hero, made for its candidate, Aditya, a Royal
 * Challengers fan: a stadium LED scoreboard on top, then a night at the
 * M. Chinnaswamy Stadium drawn on a canvas, with floodlights he can switch on
 * and off. The greeting changes with every scrape (lib/greetings.ts).
 *
 * Fan-made: red, black and gold, cricket graphics drawn here, no official
 * crest, player names or league marks.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { GREETING_NAME, pickGreeting, type SeenGreeting } from "@/lib/greetings";
import { INSTAHYRE_SEARCH, portalLineup } from "@/lib/portals";
import type { Job, RoleData } from "@/lib/types";
import { formatNumber, uniqueCompanies } from "@/lib/utils";

const LIGHTS_KEY = "jobhunt.rcb.floodlights";
const SEEN_KEY = "jobhunt.rcb.greeting";

/** The floodlight switch, remembered on this browser. On unless switched off. */
export function useFloodlights(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    try {
      // Reading a saved preference once on mount; the first paint stays "on".
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (window.localStorage.getItem(LIGHTS_KEY) === "off") setOn(false);
    } catch {
      /* storage blocked: keep the default */
    }
  }, []);
  const set = useCallback((next: boolean) => {
    setOn(next);
    try {
      window.localStorage.setItem(LIGHTS_KEY, next ? "on" : "off");
    } catch {
      /* storage blocked: the switch still works for this visit */
    }
  }, []);
  return [on, set];
}

function readSeen(): SeenGreeting | null {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SeenGreeting>;
    if (typeof value.generatedAt === "string" && typeof value.index === "number") {
      return { generatedAt: value.generatedAt, index: value.index };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeSeen(seen: SeenGreeting) {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* ignore */
  }
}

function istTime(value: string | null | undefined): string {
  if (!value) return "--:--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--";
  return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/** The name in the greeting, marked so the board can light it red. */
function withName(text: string) {
  const parts = text.split(GREETING_NAME);
  return parts.map((part, index) => (
    <span key={index}>
      {part}
      {index < parts.length - 1 ? <b>{GREETING_NAME}</b> : null}
    </span>
  ));
}

// ── The stadium scene ────────────────────────────────────────────────────────

interface Fan {
  x: number;
  row: number;
  color: string;
  size: number;
}

interface Star {
  x: number;
  y: number;
  size: number;
  phase: number;
}

interface Building {
  x: number;
  w: number;
  h: number;
  windows: Array<[number, number, number]>;
}

interface Fly {
  x: number;
  y: number;
  phase: number;
  speed: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface Six {
  start: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  trail: Array<[number, number]>;
}

interface Scene {
  w: number;
  h: number;
  stage: number;
  mobile: boolean;
  fans: Fan[];
  stars: Star[];
  skyline: Building[];
  flies: Fly[];
  sparks: Spark[];
  six: Six | null;
  /** 0 = floodlights off, 1 = on; eased toward the switch. */
  power: number;
}

/** A seeded random, so the skyline and crowd stay put between frames. */
function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function standTop(scene: Scene, x: number): number {
  const base = scene.h - scene.stage;
  return base + (scene.mobile ? 34 : 46) - Math.sin((x / scene.w) * Math.PI) * (scene.mobile ? 16 : 30);
}

function crowdRows(scene: Scene): number {
  return scene.mobile ? 5 : 6;
}

function groundTop(scene: Scene, x: number): number {
  return standTop(scene, x) + crowdRows(scene) * 8 + 14;
}

function towers(scene: Scene): Array<[number, number]> {
  const { w, mobile } = scene;
  return mobile
    ? [[w * 0.08, 96], [w * 0.92, 96]]
    : [[w * 0.05, 118], [w * 0.31, 86], [w * 0.69, 86], [w * 0.95, 118]];
}

function buildScene(w: number, h: number, stage: number): Scene {
  const mobile = w < 700;
  const random = seeded(2008);
  const scene: Scene = {
    w, h, stage, mobile, fans: [], stars: [], skyline: [], flies: [], sparks: [], six: null, power: 1,
  };
  const per = Math.ceil(w / 9);
  for (let row = 0; row < crowdRows(scene); row += 1) {
    for (let index = 0; index < per; index += 1) {
      const pick = random();
      scene.fans.push({
        x: index * 9 + (row % 2) * 4.5,
        row,
        color: pick < 0.6 ? "#EC1C24" : pick < 0.85 ? "#E2B647" : "#f3ecdc",
        size: 1.3 + random() * 1.3,
      });
    }
  }
  for (let index = 0; index < (mobile ? 70 : 150); index += 1) {
    scene.stars.push({ x: random() * w, y: random() * (h - stage) * 0.8, size: 0.4 + random() * 1.3, phase: random() * 6.3 });
  }
  let x = -10;
  while (x < w + 10) {
    const bw = 18 + random() * 46;
    const bh = 26 + random() * (mobile ? 50 : 90);
    const windows: Array<[number, number, number]> = [];
    for (let wy = 6; wy < bh - 6; wy += 9) {
      for (let wx = 4; wx < bw - 6; wx += 8) {
        if (random() < 0.32) windows.push([wx, wy, random()]);
      }
    }
    scene.skyline.push({ x, w: bw, h: bh, windows });
    x += bw + random() * 10;
  }
  for (let index = 0; index < (mobile ? 10 : 22); index += 1) {
    scene.flies.push({ x: random() * w, y: 0, phase: random() * 6.3, speed: 0.2 + random() * 0.5 });
  }
  return scene;
}

/** How lit each tower is: they power up one after another and flicker on the way. */
function towerLight(scene: Scene, index: number, t: number): number {
  const value = clamp((scene.power * 1.6 - index * 0.18) / 0.6);
  if (value > 0 && value < 1) return value * (0.6 + 0.4 * Math.abs(Math.sin(t * 37 + index)));
  return value;
}

function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, now: number, animate: boolean) {
  const { w, h, mobile } = scene;
  const t = now / 1000;
  const on = scene.power;
  const off = 1 - on;
  ctx.clearRect(0, 0, w, h);

  // Sky: red-black match night, or a navy moonlit one.
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#05050a");
  sky.addColorStop(0.55, "#16070c");
  sky.addColorStop(1, "#07070c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  if (off > 0) {
    const night = ctx.createLinearGradient(0, 0, 0, h);
    night.addColorStop(0, "#040714");
    night.addColorStop(0.6, "#0a1430");
    night.addColorStop(1, "#060a16");
    ctx.globalAlpha = off;
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;

    // Stars and the moon.
    scene.stars.forEach((star) => {
      ctx.globalAlpha = off * (0.35 + 0.65 * Math.abs(Math.sin(t * 0.8 + star.phase)));
      ctx.fillStyle = "#eef2ff";
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
      ctx.fill();
    });
    // A full moon with soft craters, clear of the switch and the towers.
    const mx = w * (mobile ? 0.74 : 0.8);
    const my = mobile ? 118 : 160;
    const radius = mobile ? 17 : 26;
    const halo = ctx.createRadialGradient(mx, my, radius * 0.6, mx, my, radius * 5.5);
    halo.addColorStop(0, "rgba(220,230,255,.32)");
    halo.addColorStop(1, "rgba(220,230,255,0)");
    ctx.globalAlpha = off;
    ctx.fillStyle = halo;
    ctx.fillRect(mx - radius * 6, my - radius * 6, radius * 12, radius * 12);
    const face = ctx.createRadialGradient(mx - radius * 0.3, my - radius * 0.3, 2, mx, my, radius);
    face.addColorStop(0, "#fffdf3");
    face.addColorStop(1, "#d9dbe6");
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.arc(mx, my, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(150,156,180,.35)";
    for (const [cx, cy, cr] of [[-0.35, -0.2, 0.22], [0.3, 0.25, 0.16], [0.1, -0.45, 0.1], [-0.15, 0.4, 0.12]]) {
      ctx.beginPath();
      ctx.arc(mx + cx * radius, my + cy * radius, cr * radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // The city behind the stands: faint at a match, windows awake on a quiet night.
  const skylineBase = standTop(scene, w / 2) + 6;
  scene.skyline.forEach((building) => {
    const top = skylineBase - building.h - Math.sin((building.x / w) * Math.PI) * (mobile ? 16 : 30);
    ctx.fillStyle = off > 0.5 ? "#0b1226" : "#120a0f";
    ctx.fillRect(building.x, top, building.w, skylineBase - top + 20);
    building.windows.forEach(([wx, wy, glow]) => {
      const lit = off * (glow > 0.45 ? 0.85 : 0.25) + on * 0.12;
      ctx.globalAlpha = lit * (0.7 + 0.3 * Math.sin(t * 0.5 + glow * 20));
      ctx.fillStyle = glow > 0.7 ? "#ffd98a" : "#f6e7b8";
      ctx.fillRect(building.x + wx, top + wy, 3, 4);
    });
    ctx.globalAlpha = 1;
  });

  // Red haze over the bowl when the lights are on.
  if (on > 0) {
    const cy = standTop(scene, w / 2);
    const haze = ctx.createRadialGradient(w / 2, cy, 10, w / 2, cy, w * 0.6);
    haze.addColorStop(0, `rgba(236,28,36,${0.3 * on})`);
    haze.addColorStop(1, "rgba(236,28,36,0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, w, h);
  }

  // Floodlight beams onto the ground.
  const pitchX = w / 2;
  const pitchY = groundTop(scene, pitchX) + (h - groundTop(scene, pitchX)) * 0.55;
  ctx.globalCompositeOperation = "lighter";
  towers(scene).forEach(([x, y], index) => {
    const lit = towerLight(scene, index, t);
    if (lit <= 0) return;
    const sway = animate ? Math.sin(t * 0.4 + index) * 0.04 : 0;
    const beam = ctx.createLinearGradient(x, y, pitchX, pitchY);
    beam.addColorStop(0, `rgba(255,246,220,${0.22 * lit})`);
    beam.addColorStop(1, "rgba(255,246,220,0)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(x - 14, y);
    ctx.lineTo(pitchX - w * (0.24 - sway), pitchY + 30);
    ctx.lineTo(pitchX + w * (0.24 + sway), pitchY + 30);
    ctx.lineTo(x + 14, y);
    ctx.fill();
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 64);
    glow.addColorStop(0, `rgba(255,248,226,${0.95 * lit})`);
    glow.addColorStop(0.2, `rgba(255,236,190,${0.4 * lit})`);
    glow.addColorStop(1, "rgba(255,236,190,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 64, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalCompositeOperation = "source-over";

  // The towers: lamps lit gold-white, or dark glass with the moon on them.
  towers(scene).forEach(([x, y], index) => {
    const lit = towerLight(scene, index, t);
    ctx.fillStyle = "#1c1b22";
    ctx.fillRect(x - 2, y + 10, 4, standTop(scene, x) - y - 10);
    ctx.fillStyle = "#24232b";
    ctx.fillRect(x - 16, y - 9, 32, 17);
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 2; j += 1) {
        ctx.fillStyle = lit > 0.05 ? `rgba(255,248,230,${0.25 + 0.75 * lit})` : "#3b4258";
        ctx.fillRect(x - 13 + i * 7, y - 6 + j * 6, 5, 4);
      }
    }
  });

  // The stand, its roof lines and the crowd.
  ctx.fillStyle = off > 0.5 ? "#070b16" : "#0c0a10";
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 10) ctx.lineTo(x, standTop(scene, x) - 8);
  ctx.lineTo(w, h);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.05 + 0.05 * on})`;
  ctx.lineWidth = 1;
  for (let k = 0; k < 3; k += 1) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 10) ctx.lineTo(x, standTop(scene, x) - 14 - k * 5);
    ctx.stroke();
  }
  scene.fans.forEach((fan) => {
    const wave = animate && on > 0.5 ? Math.max(0, Math.sin((fan.x / w) * 6 - t * 2.2 + fan.row * 0.25)) : 0;
    const lift = Math.pow(wave, 6);
    const y = standTop(scene, fan.x) + fan.row * 8 - lift * 10;
    ctx.globalAlpha = on * (0.35 + fan.row * 0.07 + lift * 0.4) + off * 0.1;
    ctx.fillStyle = off > 0.5 ? "#5a6480" : fan.color;
    ctx.beginPath();
    ctx.arc(fan.x, y, fan.size, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // The ground: mown stripes, lit green or moonlit blue.
  const top = (x: number) => groundTop(scene, x);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 10) ctx.lineTo(x, top(x));
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.clip();
  const turf = ctx.createLinearGradient(0, top(w / 2), 0, h);
  turf.addColorStop(0, on > 0.5 ? "#1d5a2c" : "#0c1a24");
  turf.addColorStop(1, on > 0.5 ? "#0b2515" : "#060d14");
  ctx.fillStyle = turf;
  ctx.fillRect(0, top(w / 2) - 40, w, h);
  const stripes = mobile ? 10 : 18;
  for (let i = 0; i < stripes; i += 2) {
    const x0 = (i / stripes) * w * 1.6 - w * 0.3;
    const x1 = ((i + 1) / stripes) * w * 1.6 - w * 0.3;
    ctx.fillStyle = `rgba(255,255,255,${0.025 + 0.03 * on})`;
    ctx.beginPath();
    ctx.moveTo(w / 2 + (x0 - w / 2) * 0.55, top(w / 2) - 40);
    ctx.lineTo(w / 2 + (x1 - w / 2) * 0.55, top(w / 2) - 40);
    ctx.lineTo(x1, h);
    ctx.lineTo(x0, h);
    ctx.fill();
  }
  if (on > 0) {
    const pool = ctx.createRadialGradient(pitchX, pitchY, 10, pitchX, pitchY, w * 0.42);
    pool.addColorStop(0, `rgba(255,250,220,${0.16 * on})`);
    pool.addColorStop(1, "rgba(255,250,220,0)");
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // LED boards along the boundary: red and gold, running when the lights are on.
  const boardY = (x: number) => top(x) - 6;
  const segment = 46;
  const shift = animate ? (t * 40) % (segment * 2) : 0;
  for (let x = -segment * 2; x < w + segment; x += segment) {
    const sx = x + shift;
    const red = Math.round((x + segment * 2) / segment) % 2 === 0;
    ctx.fillStyle = on > 0.3 ? (red ? `rgba(236,28,36,${0.55 * on})` : `rgba(226,182,71,${0.55 * on})`) : "rgba(60,70,95,.5)";
    ctx.beginPath();
    ctx.moveTo(sx, boardY(sx));
    ctx.lineTo(sx + segment - 3, boardY(sx + segment - 3));
    ctx.lineTo(sx + segment - 3, boardY(sx + segment - 3) + 5);
    ctx.lineTo(sx, boardY(sx) + 5);
    ctx.fill();
  }

  // The pitch, in perspective, with creases and stumps; covers on when it's dark.
  const y1 = top(pitchX) + (mobile ? 16 : 22);
  const y2 = h - (mobile ? 18 : 22);
  const wt = mobile ? 16 : 22;
  const wb = mobile ? 42 : 60;
  const strip = (inflate: number) => {
    ctx.beginPath();
    ctx.moveTo(pitchX - wt / 2 - inflate, y1 - inflate);
    ctx.lineTo(pitchX + wt / 2 + inflate, y1 - inflate);
    ctx.lineTo(pitchX + wb / 2 + inflate, y2 + inflate);
    ctx.lineTo(pitchX - wb / 2 - inflate, y2 + inflate);
    ctx.closePath();
  };
  const clay = ctx.createLinearGradient(0, y1, 0, y2);
  clay.addColorStop(0, on > 0.5 ? "#cdb37a" : "#4a4a52");
  clay.addColorStop(1, on > 0.5 ? "#a88b52" : "#33343c");
  ctx.fillStyle = clay;
  strip(0);
  ctx.fill();
  const crease = (y: number, width: number) => {
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.5 * on})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pitchX - width, y);
    ctx.lineTo(pitchX + width, y);
    ctx.stroke();
  };
  const span = y2 - y1;
  crease(y1 + span * 0.07, wt * 0.75);
  crease(y2 - span * 0.09, wb * 0.72);
  const stumps = (y: number, height: number, gap: number) => {
    ctx.strokeStyle = on > 0.5 ? "#f4ead2" : "#8b90a3";
    ctx.lineWidth = height > 10 ? 2 : 1.2;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(pitchX + i * gap, y);
      ctx.lineTo(pitchX + i * gap, y - height);
      ctx.stroke();
    }
    ctx.strokeStyle = "#E2B647";
    ctx.beginPath();
    ctx.moveTo(pitchX - gap, y - height - 1);
    ctx.lineTo(pitchX + gap, y - height - 1);
    ctx.stroke();
  };
  stumps(y1 + span * 0.04, mobile ? 6 : 8, 2.2);
  stumps(y2 - span * 0.05, mobile ? 12 : 17, 4);
  if (off > 0) {
    // Rain covers, with a slow sheen across them.
    ctx.globalAlpha = off;
    const cover = ctx.createLinearGradient(pitchX - wb, 0, pitchX + wb, 0);
    const sheen = animate ? (Math.sin(t * 0.6) + 1) / 2 : 0.5;
    cover.addColorStop(0, "#8e9ab8");
    cover.addColorStop(clamp(sheen - 0.15), "#a9b4cf");
    cover.addColorStop(clamp(sheen), "#dfe6f5");
    cover.addColorStop(clamp(sheen + 0.15), "#a9b4cf");
    cover.addColorStop(1, "#8e9ab8");
    ctx.fillStyle = cover;
    strip(mobile ? 4 : 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(40,50,80,.55)";
    for (let k = 1; k < 4; k += 1) {
      const y = y1 + (span * k) / 4;
      const half = (wt + (wb - wt) * (k / 4)) / 2 + (mobile ? 4 : 6);
      ctx.beginPath();
      ctx.moveTo(pitchX - half, y);
      ctx.lineTo(pitchX + half, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Fireflies over the outfield.
    scene.flies.forEach((fly, index) => {
      const fx = (fly.x + Math.sin(t * fly.speed + fly.phase) * 40 + w) % w;
      const fy = top(fx) + 20 + ((index * 37) % Math.max(20, h - top(fx) - 30)) + Math.cos(t * fly.speed * 1.3 + fly.phase) * 10;
      const glow = off * (0.3 + 0.7 * Math.abs(Math.sin(t * 1.7 + fly.phase)));
      const halo = ctx.createRadialGradient(fx, fy, 0, fx, fy, 7);
      halo.addColorStop(0, `rgba(214,255,140,${glow})`);
      halo.addColorStop(1, "rgba(214,255,140,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(fx, fy, 7, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // The six: from the batting end to the greeting, then a burst of sparks.
  const six = scene.six;
  if (six) {
    const k = Math.min(1, (now - six.start) / 1500);
    const e = 1 - Math.pow(1 - k, 2);
    const x = six.x0 + (six.x1 - six.x0) * e;
    const y = six.y0 + (six.y1 - six.y0) * e - Math.sin(e * Math.PI) * h * 0.35;
    six.trail.push([x, y]);
    if (six.trail.length > 26) six.trail.shift();
    six.trail.forEach(([tx, ty], index) => {
      ctx.globalAlpha = (index / 26) * 0.6;
      ctx.fillStyle = index % 2 ? "#E2B647" : "#EC1C24";
      ctx.beginPath();
      ctx.arc(tx, ty, 2 + index / 6, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(now / 80);
    ctx.fillStyle = "#c8101c";
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.setLineDash([2, 2]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, -22, 22, 1.1, 2.04);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    if (k >= 1) {
      for (let i = 0; i < 46; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.5 + Math.random() * 4;
        scene.sparks.push({
          x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1.5, life: 1,
          color: ["#EC1C24", "#E2B647", "#ffffff"][i % 3],
        });
      }
      scene.six = null;
    }
  }
  scene.sparks = scene.sparks.filter((spark) => (spark.life -= 0.018) > 0);
  scene.sparks.forEach((spark) => {
    spark.x += spark.vx;
    spark.y += spark.vy;
    spark.vy += 0.08;
    ctx.globalAlpha = spark.life;
    ctx.fillStyle = spark.color;
    ctx.fillRect(spark.x, spark.y, 3, 3);
  });
  ctx.globalAlpha = 1;
}

// ── The component ─────────────────────────────────────────────────────────────

interface Props {
  data: RoleData | null;
  jobs: Job[];
  best: Job | null;
  updatedAt: string | null | undefined;
  floodlights: boolean;
  setFloodlights: (on: boolean) => void;
}

export default function RcbStadium({ data, jobs, best, updatedAt, floodlights, setFloodlights }: Props) {
  const heroRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const greetRef = useRef<HTMLParagraphElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const lightsRef = useRef(floodlights);
  const redrawRef = useRef<() => void>(() => {});
  const [seen, setSeen] = useState<SeenGreeting | null>(null);
  const [flash, setFlash] = useState(false);

  const counts = useMemo(() => {
    const fresh = jobs.filter((job) => job.is_new).length;
    const remote = jobs.filter((job) => /remote|work from home|wfh/i.test(job.location)).length;
    const hybrid = jobs.filter((job) => /hybrid/i.test(`${job.location} ${job.snippet ?? ""}`)).length;
    return { fresh, companies: uniqueCompanies(jobs), remote, hybrid };
  }, [jobs]);

  const stamp = data?.generated_at ?? null;
  const greeting = useMemo(
    () => pickGreeting(stamp, { fresh: counts.fresh, companies: counts.companies }, seen),
    [stamp, counts.fresh, counts.companies, seen],
  );

  const hitSix = useCallback(() => {
    const scene = sceneRef.current;
    const canvas = canvasRef.current;
    const target = greetRef.current;
    if (!scene || !canvas || !target) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = canvas.getBoundingClientRect();
    const aim = target.getBoundingClientRect();
    scene.six = {
      start: performance.now(),
      x0: scene.w / 2,
      y0: scene.h - (scene.mobile ? 30 : 36),
      x1: Math.min(scene.w - 30, aim.left - box.left + Math.min(aim.width, 480)),
      y1: aim.top - box.top + 8,
      trail: [],
    };
    redrawRef.current();
  }, []);

  // A new scrape: remember its greeting, light the board and hit a six.
  useEffect(() => {
    if (!stamp) return;
    const previous = readSeen();
    const fresh = !previous || previous.generatedAt !== stamp;
    const picked = pickGreeting(stamp, { fresh: 0, companies: 0 }, previous);
    const next = { generatedAt: stamp, index: picked.index };
    writeSeen(next);
    // Reading the stored greeting once per scrape stamp.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeen(next);
    if (!fresh) return;
    setFlash(true);
    const timer = window.setTimeout(() => {
      setFlash(false);
      if (lightsRef.current) hitSix();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [stamp, hitSix]);

  // The canvas: sized to the hero, drawn every frame while it is on screen.
  useEffect(() => {
    const hero = heroRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!hero || !canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let visible = true;
    let last = performance.now();

    const size = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const stage = parseFloat(getComputedStyle(hero).getPropertyValue("--rcb-stage")) || 300;
      const power = sceneRef.current?.power ?? (lightsRef.current ? 1 : 0);
      sceneRef.current = buildScene(w, h, stage);
      sceneRef.current.power = power;
    };

    const tick = (now: number) => {
      frame = 0;
      const scene = sceneRef.current;
      if (!scene) return;
      const step = Math.min(0.1, (now - last) / 1000);
      last = now;
      const target = lightsRef.current ? 1 : 0;
      if (reduced.matches) scene.power = target;
      else if (scene.power !== target) {
        // Up in about 1.6 s, one tower after another; down in about 0.6 s.
        const rate = target > scene.power ? 0.62 : 1.7;
        scene.power = target > scene.power ? Math.min(target, scene.power + step * rate) : Math.max(target, scene.power - step * rate);
      }
      drawScene(ctx, scene, now, !reduced.matches);
      const busy = scene.power !== target || scene.six || scene.sparks.length;
      if (visible && !document.hidden && (!reduced.matches || busy)) frame = requestAnimationFrame(tick);
    };

    const start = () => {
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    redrawRef.current = start;

    size();
    start();
    const resize = new ResizeObserver(() => {
      size();
      start();
    });
    resize.observe(hero);
    const seenObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
    });
    seenObserver.observe(hero);
    const onVisibility = () => {
      if (!document.hidden) start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      seenObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      redrawRef.current = () => {};
    };
  }, []);

  useEffect(() => {
    lightsRef.current = floodlights;
    redrawRef.current();
  }, [floodlights]);

  const liveCount = data?.count ?? 0;
  const ticker = [
    greeting.text,
    counts.fresh ? `${counts.fresh} new ${counts.fresh === 1 ? "role" : "roles"} this scrape` : "Fresh scrape every morning",
    best ? `Top match: ${best.title} at ${best.company}` : "",
    "Ee Sala Cup Namde",
    "3peat Namde",
  ].filter(Boolean);

  return (
    <div className="rcb">
      <section className="rcb-board-wrap" aria-label="Scoreboard">
        <div className="rcb-board">
          <div className="rcb-board-head">
            <span>Today&apos;s innings · Communications</span>
            <span className="rcb-chants">
              <span className="rcb-chant">Ee Sala Cup Namde!</span>
              <i aria-hidden>★</i>
              <span className="rcb-chant is-gold">3peat Namde!</span>
            </span>
          </div>
          <div className={`rcb-ticker${flash ? " is-flash" : ""}`} aria-hidden>
            <div className="rcb-ticker-track">
              {[0, 1].map((copy) => (
                <span key={copy} className="rcb-ticker-copy">
                  {ticker.map((line, index) => (
                    <span key={index} className="rcb-ticker-item">
                      {withName(line)}
                      <i>★</i>
                    </span>
                  ))}
                </span>
              ))}
            </div>
          </div>
          <dl className="rcb-score">
            <div className="rcb-cell is-red">
              <dt>Runs · open jobs</dt>
              <dd>{data ? formatNumber(liveCount) : "--"}</dd>
              <small>+{counts.fresh} this scrape</small>
            </div>
            <div className="rcb-cell">
              <dt>Teams · companies</dt>
              <dd>{data ? formatNumber(counts.companies) : "--"}</dd>
              <small>product companies rank first</small>
            </div>
            <div className="rcb-cell is-gold">
              <dt>Away · remote</dt>
              <dd>{data ? formatNumber(counts.remote) : "--"}</dd>
              <small>{counts.hybrid} hybrid</small>
            </div>
            <div className="rcb-cell">
              <dt>Last over</dt>
              <dd className="rcb-time">{istTime(updatedAt)}</dd>
              <small>daily scrape · 3 AM IST</small>
            </div>
          </dl>
        </div>
      </section>

      <section ref={heroRef} className={`rcb-stadium${floodlights ? "" : " is-dark"}`} aria-label="Aditya's stadium">
        <canvas ref={canvasRef} className="rcb-sky" aria-hidden />
        <div className="rcb-stadium-inner">
          <div className="rcb-stadium-top">
            <p className="rcb-kicker">
              {floodlights ? "Night match · Aditya's comms innings" : "Rest day · covers on at Chinnaswamy"}
            </p>
            <button
              type="button"
              className="rcb-switch"
              role="switch"
              aria-checked={floodlights}
              onClick={() => setFloodlights(!floodlights)}
            >
              <span className="rcb-switch-track" aria-hidden>
                <span className="rcb-switch-knob" />
              </span>
              Floodlights {floodlights ? "on" : "off"}
            </button>
          </div>
          <h1 className="rcb-title">
            Hey <span className="rcb-name">{GREETING_NAME}</span>,
            <br />
            {floodlights ? "the lights are on." : "lights out tonight."}
          </h1>
          <p ref={greetRef} className="rcb-greet" aria-live="polite">
            {greeting.text}
          </p>
          <div className="rcb-actions">
            <a className="rcb-btn is-primary" href="#jobs">
              See today&apos;s line-up{liveCount ? ` · ${formatNumber(liveCount)}` : ""}
            </a>
            <button
              type="button"
              className="rcb-btn"
              onClick={() => {
                if (!floodlights) setFloodlights(true);
                window.setTimeout(hitSix, floodlights ? 0 : 1200);
              }}
            >
              Hit a six
            </button>
            <Link className="rcb-btn is-ghost" href="/">
              Change destination
            </Link>
          </div>
          <p className="rcb-chant-line">
            From the stands: <b>Ee Sala Cup Namde</b> · <b>3peat Namde</b> · Ee Sala Offer Namde
          </p>
        </div>
        <div className="rcb-venue">
          <span className="rcb-venue-tag">Venue</span>
          <span className="rcb-venue-name">M. Chinnaswamy Stadium</span>
          <span className="rcb-venue-meta">Bengaluru · pitch {floodlights ? "under lights" : "under covers"}</span>
        </div>
      </section>
    </div>
  );
}

const PORTAL_SHORT: Record<string, string> = { "Company Career Pages": "Career pages" };

/** The batting order: one chip per portal with today's count; a chip filters the cards. */
export function RcbPortals({
  jobs,
  active,
  onPick,
}: {
  jobs: Job[];
  active: string;
  onPick: (source: string) => void;
}) {
  const portals = useMemo(() => portalLineup(jobs), [jobs]);
  const batted = portals.filter((portal) => portal.count > 0).length;

  return (
    <section className="rcb-portals" aria-label="Job portals">
      <div className="rcb-portals-head">
        <span>Batting order · portals</span>
        <small>
          {batted} of {portals.length + 1} at the crease today
        </small>
      </div>
      <ul>
        {portals.map(({ name, count }) => {
          const on = active === name;
          return (
            <li key={name}>
              <button
                type="button"
                className={`rcb-portal${on ? " is-on" : ""}${count ? "" : " is-empty"}`}
                aria-pressed={on}
                disabled={!count}
                title={count ? `Show only ${name} jobs` : `No ${name} jobs in this scrape`}
                onClick={() => onPick(on ? "all" : name)}
              >
                <span>{PORTAL_SHORT[name] ?? name}</span>
                <b>{count ? formatNumber(count) : "yet to bat"}</b>
              </button>
            </li>
          );
        })}
        <li>
          <a
            className="rcb-portal is-link"
            href={INSTAHYRE_SEARCH}
            target="_blank"
            rel="noopener noreferrer"
            title="Instahyre shows jobs only to signed-in candidates, so search it directly"
          >
            <span>Instahyre</span>
            <b>search ↗</b>
          </a>
        </li>
      </ul>
    </section>
  );
}
