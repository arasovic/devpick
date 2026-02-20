import { useRef, useState, useEffect, useCallback } from "react";

const PACKAGES = [
  "react",
  "vue",
  "angular",
  "svelte",
  "next",
  "astro",
  "express",
  "fastify",
  "hono",
  "lodash",
  "axios",
  "zod",
  "prisma",
  "drizzle",
  "vite",
  "esbuild",
  "redux",
  "zustand",
  "jest",
  "vitest",
  "webpack",
  "prettier",
  "eslint",
  "pnpm",
];

const CATCHER_W = 18;
const CATCH_RADIUS = 11;
const CATCH_Y = 84;
const LEVEL_EVERY = 5;

let audioCtx: AudioContext | null = null;

function ac(): AudioContext {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
}

function sfxCatch() {
  try {
    const c = ac();
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(587, t);
    o.frequency.linearRampToValueAtTime(880, t + 0.05);
    g.gain.setValueAtTime(0.08, t);
    g.gain.linearRampToValueAtTime(0, t + 0.07);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + 0.07);
  } catch {
    /* */
  }
}

function sfxMiss() {
  try {
    const c = ac();
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(440, t);
    o.frequency.linearRampToValueAtTime(110, t + 0.3);
    g.gain.setValueAtTime(0.07, t);
    g.gain.linearRampToValueAtTime(0, t + 0.35);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + 0.35);
  } catch {
    /* */
  }
}

function sfxLevelUp() {
  try {
    const c = ac();
    const t = c.currentTime;
    [659, 784, 988, 1319, 1568].forEach((freq, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "square";
      o.frequency.value = freq;
      const start = t + i * 0.055;
      const dur = i === 4 ? 0.12 : 0.05;
      g.gain.setValueAtTime(0.06, start);
      g.gain.linearRampToValueAtTime(0, start + dur);
      o.connect(g);
      g.connect(c.destination);
      o.start(start);
      o.stop(start + dur);
    });
  } catch {
    /* */
  }
}

function sfxGameOver() {
  try {
    const c = ac();
    const t = c.currentTime;
    [523, 440, 349, 262].forEach((freq, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "square";
      o.frequency.value = freq;
      const start = t + i * 0.18;
      const dur = i === 3 ? 0.4 : 0.16;
      g.gain.setValueAtTime(0.06, start);
      g.gain.linearRampToValueAtTime(0, start + dur);
      o.connect(g);
      g.connect(c.destination);
      o.start(start);
      o.stop(start + dur);
    });
  } catch {
    /* */
  }
}

const HS_KEY = "devpick-404-hs";
function getHS(): number {
  try {
    return parseInt(localStorage.getItem(HS_KEY) || "0", 10) || 0;
  } catch {
    return 0;
  }
}
function saveHS(s: number) {
  try {
    if (s > getHS()) localStorage.setItem(HS_KEY, String(s));
  } catch {
    /* */
  }
}

interface Pkg {
  id: number;
  name: string;
  x: number;
  y: number;
  speed: number;
}

interface GS {
  phase: "ready" | "playing" | "over";
  score: number;
  lives: number;
  level: number;
  cx: number;
  pkgs: Pkg[];
  lt: number;
  ls: number;
  nid: number;
  keys: Set<string>;
  lastCatch: number;
  levelUpAt: number;
  highScore: number;
}

function fresh(): GS {
  return {
    phase: "ready",
    score: 0,
    lives: 3,
    level: 1,
    cx: 50,
    pkgs: [],
    lt: 0,
    ls: 0,
    nid: 0,
    keys: new Set(),
    lastCatch: 0,
    levelUpAt: 0,
    highScore: getHS(),
  };
}

export default function PackageCatcher() {
  const g = useRef(fresh());
  const [, rerender] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  const raf = useRef(0);

  const kick = useCallback(() => rerender((n) => n + 1), []);

  const loop = useCallback(
    (t: number) => {
      const s = g.current;
      if (s.phase !== "playing") return;

      const dt = s.lt ? t - s.lt : 16;
      s.lt = t;

      const mv = 0.45 * dt;
      if (s.keys.has("ArrowLeft") || s.keys.has("a"))
        s.cx = Math.max(CATCHER_W / 2, s.cx - mv);
      if (s.keys.has("ArrowRight") || s.keys.has("d"))
        s.cx = Math.min(100 - CATCHER_W / 2, s.cx + mv);

      const interval = Math.max(450, 1400 - s.level * 120);
      if (t - s.ls > interval) {
        s.ls = t;
        const name = PACKAGES[Math.floor(Math.random() * PACKAGES.length)];
        const x = 4 + Math.random() * 78;
        const speed = 0.016 + s.level * 0.004;
        s.pkgs.push({ id: s.nid++, name, x, y: -8, speed });
      }

      const next: Pkg[] = [];
      for (const p of s.pkgs) {
        p.y += p.speed * dt;

        if (p.y >= CATCH_Y - 6 && p.y <= CATCH_Y + 5) {
          const center = p.x + 5;
          if (Math.abs(center - s.cx) < CATCH_RADIUS) {
            s.score++;
            s.lastCatch = t;
            sfxCatch();
            const newLv = Math.floor(s.score / LEVEL_EVERY) + 1;
            if (newLv > s.level) {
              s.level = newLv;
              s.levelUpAt = t;
              sfxLevelUp();
            }
            continue;
          }
        }

        if (p.y > 105) {
          s.lives--;
          sfxMiss();
          if (s.lives <= 0) {
            s.phase = "over";
            saveHS(s.score);
            s.highScore = Math.max(s.highScore, s.score);
            sfxGameOver();
          }
          continue;
        }

        next.push(p);
      }
      s.pkgs = next;

      kick();
      if (s.phase === "playing") raf.current = requestAnimationFrame(loop);
    },
    [kick],
  );

  const start = useCallback(() => {
    const hs = Math.max(getHS(), g.current.highScore);
    Object.assign(g.current, fresh(), {
      phase: "playing" as const,
      highScore: hs,
    });
    kick();
    raf.current = requestAnimationFrame(loop);
  }, [loop, kick]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (
        (e.key === " " || e.key === "Enter") &&
        g.current.phase !== "playing"
      ) {
        e.preventDefault();
        start();
        return;
      }
      g.current.keys.add(e.key);
    };
    const up = (e: KeyboardEvent) => g.current.keys.delete(e.key);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      cancelAnimationFrame(raf.current);
    };
  }, [start]);

  const onPtr = useCallback((e: React.PointerEvent) => {
    if (g.current.phase !== "playing" || !area.current) return;
    const r = area.current.getBoundingClientRect();
    const pct = ((e.clientX - r.left) / r.width) * 100;
    g.current.cx = Math.max(
      CATCHER_W / 2,
      Math.min(100 - CATCHER_W / 2, pct),
    );
  }, []);

  const onPtrDown = useCallback(
    (e: React.PointerEvent) => {
      if (!area.current) return;
      area.current.setPointerCapture(e.pointerId);
      if (g.current.phase === "playing") {
        const r = area.current.getBoundingClientRect();
        const pct = ((e.clientX - r.left) / r.width) * 100;
        g.current.cx = Math.max(
          CATCHER_W / 2,
          Math.min(100 - CATCHER_W / 2, pct),
        );
      }
    },
    [],
  );

  const s = g.current;
  const catchGlow = s.lt - s.lastCatch < 150;
  const showLevelUp = s.lt - s.levelUpAt < 1200 && s.levelUpAt > 0;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div
        ref={area}
        className="relative aspect-[4/3] select-none overflow-hidden rounded-2xl bg-zinc-900 sm:aspect-[8/5]"
        style={{ touchAction: "none" }}
        onPointerMove={onPtr}
        onPointerDown={onPtrDown}
        onClick={() => s.phase !== "playing" && start()}
      >
        <div className="absolute left-3 top-3 z-10 flex gap-2">
          <span className="rounded-full bg-amber-500/90 px-2.5 py-1 font-mono text-xs font-bold text-white sm:py-0.5">
            {"⭐ "}
            {s.score}
          </span>
          <span className="rounded-full bg-violet-500/90 px-2.5 py-1 font-mono text-xs font-bold text-white sm:py-0.5">
            Lv {s.level}
          </span>
          <span className="rounded-full bg-red-500/90 px-2.5 py-1 font-mono text-xs font-bold text-white sm:py-0.5">
            {"♥".repeat(Math.max(0, s.lives))}
            {"♡".repeat(Math.max(0, 3 - s.lives))}
          </span>
        </div>

        {s.pkgs.map((p) => (
          <div
            key={p.id}
            className="absolute whitespace-nowrap rounded border border-zinc-700/60 bg-zinc-800/90 px-2 py-1 font-mono text-xs text-zinc-300"
            style={{ left: `${p.x}%`, top: `${p.y}%` }}
          >
            {"📦 "}
            {p.name}
          </div>
        ))}

        {s.phase === "playing" && (
          <div
            className={`absolute flex h-10 items-center justify-center rounded-lg border-2 bg-zinc-800 transition-colors duration-100 sm:h-8 ${
              catchGlow
                ? "border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.4)]"
                : "border-zinc-600"
            }`}
            style={{
              left: `${s.cx - CATCHER_W / 2}%`,
              top: `${CATCH_Y}%`,
              width: `${CATCHER_W}%`,
            }}
          >
            <span className="font-mono text-sm text-green-400 sm:text-xs">
              {"> _"}
            </span>
          </div>
        )}

        {showLevelUp && s.phase === "playing" && (
          <div className="absolute left-1/2 top-1/3 z-20 -translate-x-1/2 animate-bounce">
            <span className="rounded-full bg-violet-500/90 px-4 py-1.5 font-mono text-sm font-bold text-white shadow-lg">
              Level {s.level}!
            </span>
          </div>
        )}

        {s.phase === "ready" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <div className="text-5xl sm:text-6xl">📦</div>
            <p className="font-mono text-base text-zinc-400 sm:text-sm">
              Tap to start
            </p>
            <p className="text-sm text-zinc-600 sm:text-xs">
              Drag or ← → to move
            </p>
            {s.highScore > 0 && (
              <p className="mt-1 font-mono text-xs text-amber-500/70">
                Best: {s.highScore}
              </p>
            )}
          </div>
        )}

        {s.phase === "over" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-900/90">
            <p className="font-mono text-lg font-bold text-red-400 sm:text-xl">
              npm ERR! build failed
            </p>
            <p className="text-sm text-zinc-400">
              Level {s.level} · Caught{" "}
              <span className="font-mono font-bold text-amber-400">
                {s.score}
              </span>{" "}
              package
              {s.score !== 1 ? "s" : ""}
            </p>
            {s.highScore > s.score && (
              <p className="font-mono text-xs text-zinc-600">
                Best: {s.highScore}
              </p>
            )}
            {s.score >= s.highScore && s.score > 0 && (
              <p className="font-mono text-xs text-amber-400">
                New high score!
              </p>
            )}
            <button
              className="mt-2 rounded-lg bg-accent-500 px-6 py-3 font-mono text-sm font-bold text-white transition-colors hover:bg-accent-400 sm:px-5 sm:py-2.5"
              onClick={(e) => {
                e.stopPropagation();
                start();
              }}
            >
              npm run retry
            </button>
          </div>
        )}

        {s.phase === "playing" && (
          <p className="absolute bottom-1.5 w-full text-center text-[11px] text-zinc-700 sm:text-[10px]">
            Catch the falling packages!
          </p>
        )}
      </div>
    </div>
  );
}
