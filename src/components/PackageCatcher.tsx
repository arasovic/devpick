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

const DANGER_NAMES = ["malware", "cryptominer", "backdoor", "trojan", "rm-rf"];

type PkgType = "normal" | "danger" | "node_modules" | "leftpad" | "golden";

const CATCHER_W = 18;
const CATCHER_W_SHRINK = 10;
const CATCH_RADIUS = 11;
const CATCH_RADIUS_SHRINK = 6;

const MOBILE_CATCHER_W = 26;
const MOBILE_CATCHER_W_SHRINK = 16;
const MOBILE_CATCH_RADIUS = 15;
const MOBILE_CATCH_RADIUS_SHRINK = 10;
const CATCH_Y = 84;
const LEVEL_EVERY = 5;
const BANNER_DURATION = 1500;
const SHRINK_DURATION = 3000;

const SCORE_MILESTONES: Record<number, string> = {
  10: "npm addict",
  25: "dependency hoarder",
  42: "DON'T PANIC",
  50: "half centurion",
  69: "nice.",
  100: "installed the internet",
};

const LEVEL_TITLES: Record<number, string> = {
  3: "Junior Dev",
  5: "Mid-level Dev",
  8: "Senior Dev",
  10: "Staff Engineer",
  15: "Principal Engineer",
  20: "CTO",
};

const KONAMI_SEQ = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "b",
  "a",
];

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

function sfxDanger() {
  try {
    const c = ac();
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(480, t);
    o.frequency.linearRampToValueAtTime(320, t + 0.15);
    g.gain.setValueAtTime(0.08, t);
    g.gain.linearRampToValueAtTime(0, t + 0.2);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + 0.2);
  } catch {
    /* */
  }
}

function sfxGolden() {
  try {
    const c = ac();
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(1047, t);
    o.frequency.linearRampToValueAtTime(2093, t + 0.15);
    g.gain.setValueAtTime(0.07, t);
    g.gain.linearRampToValueAtTime(0, t + 0.2);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + 0.2);
  } catch {
    /* */
  }
}

function sfxNodeModules() {
  try {
    const c = ac();
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(120, t);
    o.frequency.linearRampToValueAtTime(60, t + 0.3);
    g.gain.setValueAtTime(0.1, t);
    g.gain.linearRampToValueAtTime(0, t + 0.35);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + 0.35);
  } catch {
    /* */
  }
}

function sfxLeftpad() {
  try {
    const c = ac();
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(800, t);
    o.frequency.linearRampToValueAtTime(200, t + 0.15);
    g.gain.setValueAtTime(0.06, t);
    g.gain.linearRampToValueAtTime(0, t + 0.2);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + 0.2);
  } catch {
    /* */
  }
}

function sfxDodge() {
  try {
    const c = ac();
    const t = c.currentTime;
    [784, 1047].forEach((freq, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "square";
      o.frequency.value = freq;
      const start = t + i * 0.08;
      g.gain.setValueAtTime(0.06, start);
      g.gain.linearRampToValueAtTime(0, start + 0.06);
      o.connect(g);
      g.connect(c.destination);
      o.start(start);
      o.stop(start + 0.06);
    });
  } catch {
    /* */
  }
}

function sfxKonami() {
  try {
    const c = ac();
    const t = c.currentTime;
    [1047, 1175, 1319, 1397, 1568, 1760, 1319].forEach((freq, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "square";
      o.frequency.value = freq;
      const start = t + i * 0.08;
      const dur = i === 6 ? 0.16 : 0.07;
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

function rollPkgType(level: number): PkgType {
  const r = Math.random() * 100;
  let threshold = 0;
  if (level >= 4) {
    threshold += 2;
    if (r < threshold) return "golden";
  }
  if (level >= 3) {
    threshold += 3;
    if (r < threshold) return "node_modules";
  }
  if (level >= 2) {
    threshold += 5;
    if (r < threshold) return "leftpad";
    threshold += 8;
    if (r < threshold) return "danger";
  }
  return "normal";
}

function speedMult(type: PkgType): number {
  switch (type) {
    case "danger":
      return 1.2;
    case "node_modules":
      return 0.5;
    case "leftpad":
      return 0.9;
    case "golden":
      return 0.8;
    default:
      return 1;
  }
}

function pkgName(type: PkgType): string {
  if (type === "danger")
    return DANGER_NAMES[Math.floor(Math.random() * DANGER_NAMES.length)];
  if (type === "node_modules") return "node_modules";
  if (type === "leftpad") return "left-pad";
  return PACKAGES[Math.floor(Math.random() * PACKAGES.length)];
}

function pkgStyle(type: PkgType): {
  bg: string;
  icon: string;
  border: string;
} {
  switch (type) {
    case "danger":
      return { bg: "bg-red-900/90", icon: "💣", border: "border-red-500/60" };
    case "node_modules":
      return {
        bg: "bg-blue-900/90",
        icon: "📁",
        border: "border-blue-700/60",
      };
    case "leftpad":
      return {
        bg: "bg-yellow-900/90",
        icon: "⚠️",
        border: "border-yellow-700/60",
      };
    case "golden":
      return {
        bg: "bg-amber-700/90",
        icon: "✨",
        border: "border-amber-400/60",
      };
    default:
      return {
        bg: "bg-zinc-800/90",
        icon: "📦",
        border: "border-zinc-700/60",
      };
  }
}

function bannerBg(color: string): string {
  switch (color) {
    case "violet":
      return "bg-violet-500/90";
    case "amber":
      return "bg-amber-500/90";
    case "green":
      return "bg-green-500/90";
    case "red":
      return "bg-red-500/90";
    case "blue":
      return "bg-blue-500/90";
    case "yellow":
      return "bg-yellow-500/90";
    default:
      return "bg-zinc-500/90";
  }
}

function setBanner(s: GS, text: string, color: string, t: number) {
  s.bannerAt = t;
  s.bannerText = text;
  s.bannerColor = color;
}

function getLevelTitle(level: number): string | null {
  let title: string | null = null;
  const levels = Object.keys(LEVEL_TITLES)
    .map(Number)
    .sort((a, b) => a - b);
  for (const lv of levels) {
    if (level >= lv) title = LEVEL_TITLES[lv];
  }
  return title;
}

function checkScoreEvents(s: GS, t: number) {
  const newLv = Math.floor(s.score / LEVEL_EVERY) + 1;
  if (newLv > s.level) {
    s.level = newLv;
    sfxLevelUp();
    if (LEVEL_TITLES[s.level]) {
      setBanner(s, LEVEL_TITLES[s.level], "violet", t);
    } else {
      setBanner(s, `Level ${s.level}!`, "violet", t);
    }
  }
  if (SCORE_MILESTONES[s.score]) {
    setBanner(s, SCORE_MILESTONES[s.score], "amber", t);
  }
}

interface Pkg {
  id: number;
  name: string;
  x: number;
  y: number;
  speed: number;
  type: PkgType;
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
  highScore: number;
  shrinkUntil: number;
  konamiBuffer: string[];
  konamiActive: boolean;
  bannerAt: number;
  bannerText: string;
  bannerColor: string;
  mobile: boolean;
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
    highScore: 0,
    shrinkUntil: 0,
    konamiBuffer: [],
    konamiActive: false,
    bannerAt: 0,
    bannerText: "",
    bannerColor: "",
    mobile: false,
  };
}

export default function PackageCatcher() {
  const g = useRef(fresh());
  const [, rerender] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const raf = useRef(0);

  const kick = useCallback(() => rerender((n) => n + 1), []);

  useEffect(() => {
    g.current.highScore = getHS();
    kick();
  }, [kick]);

  useEffect(() => {
    if (expanded) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
  }, [expanded]);

  const loop = useCallback(
    (t: number) => {
      const s = g.current;
      if (s.phase !== "playing") return;

      const dt = s.lt ? t - s.lt : 16;
      s.lt = t;

      const isShrunk = t < s.shrinkUntil;
      const cW = s.mobile ? MOBILE_CATCHER_W : CATCHER_W;
      const cWS = s.mobile ? MOBILE_CATCHER_W_SHRINK : CATCHER_W_SHRINK;
      const curW = isShrunk ? cWS : cW;

      s.cx = Math.max(curW / 2, Math.min(100 - curW / 2, s.cx));

      const mv = 0.08 * dt;
      if (s.keys.has("ArrowLeft") || s.keys.has("a"))
        s.cx = Math.max(curW / 2, s.cx - mv);
      if (s.keys.has("ArrowRight") || s.keys.has("d"))
        s.cx = Math.min(100 - curW / 2, s.cx + mv);

      const interval = Math.max(450, 1400 - s.level * 120);
      if (t - s.ls > interval) {
        s.ls = t;
        const type = rollPkgType(s.level);
        const name = pkgName(type);
        const x = 4 + Math.random() * 78;
        const baseSpeed = 0.016 + s.level * 0.004;
        const speed = baseSpeed * speedMult(type);
        s.pkgs.push({ id: s.nid++, name, x, y: -8, speed, type });
      }

      const cR = s.mobile ? MOBILE_CATCH_RADIUS : CATCH_RADIUS;
      const cRS = s.mobile ? MOBILE_CATCH_RADIUS_SHRINK : CATCH_RADIUS_SHRINK;
      const catchR = isShrunk ? cRS : cR;
      const next: Pkg[] = [];
      for (const p of s.pkgs) {
        p.y += p.speed * dt;

        if (p.y >= CATCH_Y - 6 && p.y <= CATCH_Y + 5) {
          const center = p.x + 5;
          if (Math.abs(center - s.cx) < catchR) {
            s.lastCatch = t;
            switch (p.type) {
              case "normal":
                s.score++;
                sfxCatch();
                break;
              case "danger":
                s.lives--;
                sfxDanger();
                setBanner(s, "MALWARE!", "red", t);
                if (s.lives <= 0) {
                  s.phase = "over";
                  saveHS(s.score);
                  s.highScore = Math.max(s.highScore, s.score);
                  sfxGameOver();
                }
                break;
              case "node_modules":
                s.score += 5;
                sfxNodeModules();
                setBanner(s, "+5 node_modules", "blue", t);
                break;
              case "leftpad":
                s.score++;
                s.shrinkUntil = t + SHRINK_DURATION;
                sfxLeftpad();
                setBanner(s, "LEFT-PAD!", "yellow", t);
                break;
              case "golden": {
                const maxLives = s.konamiActive ? 9 : 5;
                if (s.lives < maxLives) s.lives++;
                sfxGolden();
                setBanner(s, "+1 ♥", "green", t);
                break;
              }
            }
            checkScoreEvents(s, t);
            continue;
          }
        }

        if (p.y > 105) {
          switch (p.type) {
            case "danger":
              s.score += 2;
              sfxDodge();
              setBanner(s, "Dodged! +2", "green", t);
              checkScoreEvents(s, t);
              break;
            case "golden":
              break;
            default:
              s.lives--;
              sfxMiss();
              if (s.lives <= 0) {
                s.phase = "over";
                saveHS(s.score);
                s.highScore = Math.max(s.highScore, s.score);
                sfxGameOver();
              }
              break;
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
    const wasKonami = g.current.konamiActive;
    const isMobile = (area.current?.clientWidth || 600) < 500;
    Object.assign(g.current, fresh(), {
      phase: "playing" as const,
      highScore: hs,
      konamiActive: wasKonami,
      lives: wasKonami ? 9 : 3,
      mobile: isMobile,
    });
    if (isMobile) setExpanded(true);
    kick();
    raf.current = requestAnimationFrame(loop);
  }, [loop, kick]);

  const collapse = useCallback(() => {
    setExpanded(false);
    g.current.phase = "ready";
    cancelAnimationFrame(raf.current);
    kick();
  }, [kick]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      const s = g.current;
      s.konamiBuffer.push(e.key);
      if (s.konamiBuffer.length > 10) s.konamiBuffer.shift();
      if (
        s.konamiBuffer.length === 10 &&
        s.konamiBuffer.every((k, i) => k === KONAMI_SEQ[i]) &&
        !s.konamiActive
      ) {
        s.konamiActive = true;
        if (s.phase === "playing") s.lives = 9;
        setBanner(s, "CHEAT ACTIVATED", "violet", performance.now());
        sfxKonami();
        kick();
        if (s.phase !== "playing") setTimeout(() => kick(), BANNER_DURATION);
      }

      if (
        (e.key === " " || e.key === "Enter") &&
        s.phase !== "playing"
      ) {
        e.preventDefault();
        start();
        return;
      }
      s.keys.add(e.key);
    };
    const up = (e: KeyboardEvent) => g.current.keys.delete(e.key);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      cancelAnimationFrame(raf.current);
    };
  }, [start, kick]);

  const getCurW = useCallback(() => {
    const s = g.current;
    const isShrunk = performance.now() < s.shrinkUntil;
    const base = s.mobile ? MOBILE_CATCHER_W : CATCHER_W;
    const shrunk = s.mobile ? MOBILE_CATCHER_W_SHRINK : CATCHER_W_SHRINK;
    return isShrunk ? shrunk : base;
  }, []);

  const onPtr = useCallback(
    (e: React.PointerEvent) => {
      if (g.current.phase !== "playing" || !area.current) return;
      const r = area.current.getBoundingClientRect();
      const pct = ((e.clientX - r.left) / r.width) * 100;
      const curW = getCurW();
      g.current.cx = Math.max(curW / 2, Math.min(100 - curW / 2, pct));
      kick();
    },
    [kick, getCurW],
  );

  const onPtrDown = useCallback(
    (e: React.PointerEvent) => {
      if (!area.current) return;
      area.current.setPointerCapture(e.pointerId);
      if (g.current.phase === "playing") {
        const r = area.current.getBoundingClientRect();
        const pct = ((e.clientX - r.left) / r.width) * 100;
        const curW = getCurW();
        g.current.cx = Math.max(curW / 2, Math.min(100 - curW / 2, pct));
      }
    },
    [getCurW],
  );

  const s = g.current;
  const now = performance.now();
  const catchGlow = s.lt - s.lastCatch < 150;
  const isShrunk = s.phase === "playing" && now < s.shrinkUntil;
  const baseW = s.mobile ? MOBILE_CATCHER_W : CATCHER_W;
  const shrunkW = s.mobile ? MOBILE_CATCHER_W_SHRINK : CATCHER_W_SHRINK;
  const catcherW = isShrunk ? shrunkW : baseW;
  const bannerVisible = s.bannerAt > 0 && now - s.bannerAt < BANNER_DURATION;
  const levelTitle = getLevelTitle(s.level);

  return (
    <div
      className={
        expanded
          ? "fixed inset-0 z-50"
          : "mx-auto w-full max-w-3xl"
      }
    >
      <div
        ref={area}
        className={`relative select-none overflow-hidden bg-zinc-900 ${
          expanded
            ? "h-full w-full"
            : "aspect-[16/9] rounded-2xl sm:aspect-[8/5]"
        }`}
        style={{ touchAction: "none" }}
        onPointerMove={onPtr}
        onPointerDown={onPtrDown}
        onClick={() => s.phase !== "playing" && start()}
      >
        {expanded && (
          <button
            className="absolute right-3 top-3 z-30 rounded-full bg-zinc-800/80 px-2.5 py-1 font-mono text-xs text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
            onClick={(e) => {
              e.stopPropagation();
              collapse();
            }}
          >
            ✕
          </button>
        )}

        {s.phase === "playing" && (
          <div className="absolute left-3 top-3 z-10 flex gap-2">
            <span className="rounded-full bg-amber-500/90 px-2.5 py-1 font-mono text-xs font-bold text-white sm:py-0.5">
              {"⭐ "}
              {s.score}
            </span>
            <span className="rounded-full bg-violet-500/90 px-2.5 py-1 font-mono text-xs font-bold text-white sm:py-0.5">
              Lv {s.level}
            </span>
            <span className="rounded-full bg-red-500/90 px-2.5 py-1 font-mono text-xs font-bold text-white sm:py-0.5">
              {s.lives > 5
                ? `♥ ${s.lives}`
                : `${"♥".repeat(Math.max(0, s.lives))}${"♡".repeat(Math.max(0, 3 - s.lives))}`}
            </span>
          </div>
        )}

        {s.phase === "playing" &&
          s.pkgs.map((p) => {
            const st = pkgStyle(p.type);
            return (
              <div
                key={p.id}
                className={`absolute whitespace-nowrap rounded border ${st.border} ${st.bg} px-2 py-1 font-mono text-xs text-zinc-300`}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
              >
                {st.icon} {p.name}
              </div>
            );
          })}

        {s.phase === "playing" && (
          <div
            className={`absolute flex h-10 items-center justify-center rounded-lg border-2 bg-zinc-800 transition-colors duration-100 sm:h-8 ${
              isShrunk
                ? "animate-pulse border-yellow-400 shadow-[0_0_12px_rgba(250,204,21,0.4)]"
                : catchGlow
                  ? "border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.4)]"
                  : "border-zinc-600"
            }`}
            style={{
              left: `${s.cx - catcherW / 2}%`,
              top: `${CATCH_Y}%`,
              width: `${catcherW}%`,
            }}
          >
            <span className="font-mono text-sm text-green-400 sm:text-xs">
              {"> _"}
            </span>
          </div>
        )}

        {bannerVisible && s.phase === "playing" && (
          <div className="absolute left-1/2 top-1/3 z-20 -translate-x-1/2 animate-bounce">
            <span
              className={`rounded-full ${bannerBg(s.bannerColor)} px-4 py-1.5 font-mono text-sm font-bold text-white shadow-lg`}
            >
              {s.bannerText}
            </span>
          </div>
        )}

        {s.phase === "ready" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 sm:gap-4">
            {bannerVisible && (
              <div className="animate-bounce">
                <span
                  className={`rounded-full ${bannerBg(s.bannerColor)} px-3 py-1 font-mono text-xs font-bold text-white shadow-lg sm:px-4 sm:py-1.5 sm:text-sm`}
                >
                  {s.bannerText}
                </span>
              </div>
            )}
            <div className="text-2xl sm:text-6xl">📦</div>
            <p className="font-mono text-xs text-zinc-400 sm:text-sm">
              Tap to start
            </p>
            <p className="hidden text-xs text-zinc-600 sm:block">
              Drag or ← → to move
            </p>
            {s.highScore > 0 && (
              <p className="font-mono text-[10px] text-amber-500/70 sm:text-xs">
                Best: {s.highScore}
              </p>
            )}
          </div>
        )}

        {s.phase === "over" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-900">
            {bannerVisible && (
              <div className="animate-bounce">
                <span
                  className={`rounded-full ${bannerBg(s.bannerColor)} px-4 py-1.5 font-mono text-sm font-bold text-white shadow-lg`}
                >
                  {s.bannerText}
                </span>
              </div>
            )}
            <p className="font-mono text-lg font-bold text-red-400 sm:text-xl">
              npm ERR! build failed
            </p>
            <p className="text-sm text-zinc-400">
              Level {s.level}
              {levelTitle ? ` · ${levelTitle}` : ""} · Caught{" "}
              <span className="font-mono font-bold text-amber-400">
                {s.score}
              </span>{" "}
              package
              {s.score !== 1 ? "s" : ""}
            </p>
            {s.konamiActive && (
              <p className="font-mono text-xs text-violet-400">konami mode</p>
            )}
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
            <div className="mt-2 flex gap-3">
              <button
                className="rounded-lg bg-accent-500 px-6 py-3 font-mono text-sm font-bold text-white transition-colors hover:bg-accent-400 sm:px-5 sm:py-2.5"
                onClick={(e) => {
                  e.stopPropagation();
                  start();
                }}
              >
                npm run retry
              </button>
              {expanded && (
                <button
                  className="rounded-lg border border-zinc-600 bg-zinc-800 px-5 py-3 font-mono text-sm text-zinc-400 transition-colors hover:border-zinc-500 hover:text-white sm:py-2.5"
                  onClick={(e) => {
                    e.stopPropagation();
                    collapse();
                  }}
                >
                  Exit
                </button>
              )}
            </div>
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
