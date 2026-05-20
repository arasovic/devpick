import { useRef, useState, useEffect, useCallback } from "react";
import { track } from "../lib/analytics";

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
type GetAudioContext = () => AudioContext;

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

function sfxCatch(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxMiss(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxLevelUp(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxGameOver(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxDanger(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxGolden(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxNodeModules(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxLeftpad(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxDodge(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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

function sfxKonami(getAudioContext: GetAudioContext) {
  try {
    const c = getAudioContext();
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
  if (type === "danger") return DANGER_NAMES[Math.floor(Math.random() * DANGER_NAMES.length)];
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
      return { bg: "bg-scarlet/10", icon: "💣", border: "border-scarlet" };
    case "node_modules":
      return {
        bg: "bg-coal",
        icon: "📁",
        border: "border-rule-strong",
      };
    case "leftpad":
      return {
        bg: "bg-coal",
        icon: "⚠️",
        border: "border-amber",
      };
    case "golden":
      return {
        bg: "bg-coal",
        icon: "✨",
        border: "border-amber",
      };
    default:
      return {
        bg: "bg-coal",
        icon: "📦",
        border: "border-bone",
      };
  }
}

function bannerBg(color: string): string {
  switch (color) {
    case "violet":
      return "bg-amber text-coal";
    case "amber":
      return "bg-amber text-coal";
    case "green":
      return "bg-go text-coal";
    case "red":
      return "bg-scarlet text-lab";
    case "blue":
      return "bg-amber text-coal";
    case "yellow":
      return "bg-amber text-coal";
    default:
      return "bg-bone text-coal";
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

function checkScoreEvents(s: GS, t: number, getAudioContext: GetAudioContext) {
  const newLv = Math.floor(s.score / LEVEL_EVERY) + 1;
  if (newLv > s.level) {
    s.level = newLv;
    sfxLevelUp(getAudioContext);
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
  const audioContext = useRef<AudioContext | null>(null);

  const kick = useCallback(() => rerender((n) => n + 1), []);
  const getAudioContext = useCallback(() => {
    if (!audioContext.current) audioContext.current = new AudioContext();
    return audioContext.current;
  }, []);

  useEffect(() => {
    return () => {
      const ctx = audioContext.current;
      audioContext.current = null;
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
    };
  }, []);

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
      if (s.keys.has("ArrowLeft") || s.keys.has("a")) s.cx = Math.max(curW / 2, s.cx - mv);
      if (s.keys.has("ArrowRight") || s.keys.has("d")) s.cx = Math.min(100 - curW / 2, s.cx + mv);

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
                sfxCatch(getAudioContext);
                break;
              case "danger":
                s.lives--;
                sfxDanger(getAudioContext);
                setBanner(s, "MALWARE!", "red", t);
                if (s.lives <= 0) {
                  s.phase = "over";
                  saveHS(s.score);
                  s.highScore = Math.max(s.highScore, s.score);
                  sfxGameOver(getAudioContext);
                  track("catcher_over", { score: s.score, level: s.level });
                }
                break;
              case "node_modules":
                s.score += 5;
                sfxNodeModules(getAudioContext);
                setBanner(s, "+5 node_modules", "blue", t);
                break;
              case "leftpad":
                s.score++;
                s.shrinkUntil = t + SHRINK_DURATION;
                sfxLeftpad(getAudioContext);
                setBanner(s, "LEFT-PAD!", "yellow", t);
                break;
              case "golden": {
                const maxLives = s.konamiActive ? 9 : 5;
                if (s.lives < maxLives) s.lives++;
                sfxGolden(getAudioContext);
                setBanner(s, "+1 ♥", "green", t);
                break;
              }
            }
            checkScoreEvents(s, t, getAudioContext);
            continue;
          }
        }

        if (p.y > 105) {
          switch (p.type) {
            case "danger":
              s.score += 2;
              sfxDodge(getAudioContext);
              setBanner(s, "Dodged! +2", "green", t);
              checkScoreEvents(s, t, getAudioContext);
              break;
            case "golden":
              break;
            default:
              s.lives--;
              sfxMiss(getAudioContext);
              if (s.lives <= 0) {
                s.phase = "over";
                saveHS(s.score);
                s.highScore = Math.max(s.highScore, s.score);
                sfxGameOver(getAudioContext);
                track("catcher_over", { score: s.score, level: s.level });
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
    [kick, getAudioContext]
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
    track("catcher_start");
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
        sfxKonami(getAudioContext);
        kick();
        if (s.phase !== "playing") setTimeout(() => kick(), BANNER_DURATION);
      }

      if ((e.key === " " || e.key === "Enter") && s.phase !== "playing") {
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
  }, [start, kick, getAudioContext]);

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
    [kick, getCurW]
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
    [getCurW]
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
    <div className={expanded ? "fixed inset-0 z-50" : "mx-auto w-full max-w-3xl"}>
      <div
        ref={area}
        className={`relative select-none overflow-hidden bg-coal border border-rule-dark ${
          expanded ? "h-full w-full" : "aspect-[16/9] sm:aspect-[8/5]"
        }`}
        style={{ touchAction: "none" }}
        onPointerMove={onPtr}
        onPointerDown={onPtrDown}
        onClick={() => s.phase !== "playing" && start()}
      >
        {expanded && (
          <button
            className="absolute right-3 top-3 z-30 border border-bone bg-coal px-2.5 py-1 type-mono text-[11px] text-mute-dark hover:bg-bone hover:text-coal"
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
            <span className="border border-amber bg-coal px-2.5 py-1 type-mono-strong text-[11px] text-amber sm:py-0.5">
              {"⭐ "}
              {s.score}
            </span>
            <span className="border border-bone bg-coal px-2.5 py-1 type-mono-strong text-[11px] text-bone sm:py-0.5">
              Lv {s.level}
            </span>
            <span className="border border-scarlet bg-coal px-2.5 py-1 type-mono-strong text-[11px] text-scarlet sm:py-0.5">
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
                className={`absolute whitespace-nowrap border ${st.border} ${st.bg} px-2 py-1 type-mono text-[11px] text-bone`}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
              >
                {st.icon} {p.name}
              </div>
            );
          })}

        {s.phase === "playing" && (
          <div
            className={`absolute flex h-10 items-center justify-center border-2 bg-amber/10 sm:h-8 ${
              isShrunk
                ? "animate-pulse border-amber shadow-[0_0_14px_rgba(217,124,46,0.45)]"
                : catchGlow
                  ? "border-amber shadow-[0_0_18px_rgba(217,124,46,0.65)]"
                  : "border-amber"
            }`}
            style={{
              left: `${s.cx - catcherW / 2}%`,
              top: `${CATCH_Y}%`,
              width: `${catcherW}%`,
            }}
          >
            <span className="type-mono-strong text-[12px] text-go sm:text-[11px]">{"> _"}</span>
          </div>
        )}

        {bannerVisible && s.phase === "playing" && (
          <div className="absolute left-1/2 top-1/3 z-20 -translate-x-1/2 animate-bounce">
            <span
              className={`${bannerBg(s.bannerColor)} px-4 py-1.5 type-mono-strong text-[12px] shadow-[0_4px_18px_rgba(19,22,26,0.55)]`}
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
                  className={`${bannerBg(s.bannerColor)} px-3 py-1 type-mono-strong text-[11px] sm:px-4 sm:py-1.5 sm:text-[12px] shadow-[0_4px_16px_rgba(19,22,26,0.5)]`}
                >
                  {s.bannerText}
                </span>
              </div>
            )}
            <div className="text-2xl sm:text-6xl">📦</div>
            <p className="type-mono text-[11px] text-mute-dark sm:text-[12px]">Tap to start</p>
            <p className="hidden type-mono text-[11px] text-mute-dark sm:block">
              Drag or ← → to move
            </p>
            {s.highScore > 0 && (
              <p className="type-mono text-[10px] text-amber sm:text-[11px]">Best: {s.highScore}</p>
            )}
          </div>
        )}

        {s.phase === "over" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-coal">
            {bannerVisible && (
              <div className="animate-bounce">
                <span
                  className={`${bannerBg(s.bannerColor)} px-4 py-1.5 type-mono-strong text-[12px] shadow-[0_4px_18px_rgba(19,22,26,0.55)]`}
                >
                  {s.bannerText}
                </span>
              </div>
            )}
            <p className="type-mono-strong text-[18px] text-scarlet sm:text-[20px]">
              npm ERR! build failed
            </p>
            <p className="type-body text-[13px] text-mute-dark">
              Level {s.level}
              {levelTitle ? ` · ${levelTitle}` : ""} · Caught{" "}
              <span className="type-mono-strong text-amber">{s.score}</span> package
              {s.score !== 1 ? "s" : ""}
            </p>
            {s.konamiActive && <p className="type-mono text-[11px] text-amber">konami mode</p>}
            {s.highScore > s.score && (
              <p className="type-mono text-[11px] text-mute-dark">Best: {s.highScore}</p>
            )}
            {s.score >= s.highScore && s.score > 0 && (
              <p className="type-mono text-[11px] text-amber">New high score!</p>
            )}
            <div className="mt-2 flex gap-3">
              <button
                className="border border-bone bg-coal px-6 py-3 type-mono-strong text-[12px] text-bone hover:bg-bone hover:text-coal sm:px-5 sm:py-2.5"
                onClick={(e) => {
                  e.stopPropagation();
                  start();
                }}
              >
                npm run retry
              </button>
              {expanded && (
                <button
                  className="border border-rule-dark bg-coal px-5 py-3 type-mono text-[12px] text-mute-dark hover:border-bone hover:text-bone sm:py-2.5"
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
          <p className="absolute bottom-1.5 w-full text-center type-mono text-[11px] text-mute-dark sm:text-[10px]">
            Catch the falling packages!
          </p>
        )}
      </div>
    </div>
  );
}
