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

interface Tone {
  frequency: number;
  volume: number;
  duration: number;
  wave?: OscillatorType;
  delay?: number;
  sweep?: { to: number; at: number };
}

function arpeggio(
  frequencies: number[],
  step: number,
  duration: number,
  lastDuration: number
): Tone[] {
  return frequencies.map((frequency, index) => ({
    frequency,
    volume: 0.06,
    delay: index * step,
    duration: index === frequencies.length - 1 ? lastDuration : duration,
  }));
}

const SOUNDS = {
  catch: [{ frequency: 587, sweep: { to: 880, at: 0.05 }, volume: 0.08, duration: 0.07 }],
  miss: [{ frequency: 440, sweep: { to: 110, at: 0.3 }, volume: 0.07, duration: 0.35 }],
  danger: [{ frequency: 480, sweep: { to: 320, at: 0.15 }, volume: 0.08, duration: 0.2 }],
  golden: [
    { wave: "sine", frequency: 1047, sweep: { to: 2093, at: 0.15 }, volume: 0.07, duration: 0.2 },
  ],
  nodeModules: [
    { wave: "sine", frequency: 120, sweep: { to: 60, at: 0.3 }, volume: 0.1, duration: 0.35 },
  ],
  leftpad: [
    { wave: "sawtooth", frequency: 800, sweep: { to: 200, at: 0.15 }, volume: 0.06, duration: 0.2 },
  ],
  levelUp: arpeggio([659, 784, 988, 1319, 1568], 0.055, 0.05, 0.12),
  gameOver: arpeggio([523, 440, 349, 262], 0.18, 0.16, 0.4),
  dodge: arpeggio([784, 1047], 0.08, 0.06, 0.06),
  konami: arpeggio([1047, 1175, 1319, 1397, 1568, 1760, 1319], 0.08, 0.07, 0.16),
} satisfies Record<string, Tone[]>;

function playSoundIfAvailable(getAudioContext: GetAudioContext, tones: Tone[]) {
  try {
    const context = getAudioContext();
    const now = context.currentTime;
    for (const tone of tones) {
      const start = now + (tone.delay ?? 0);
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = tone.wave ?? "square";
      oscillator.frequency.setValueAtTime(tone.frequency, start);
      if (tone.sweep)
        oscillator.frequency.linearRampToValueAtTime(tone.sweep.to, start + tone.sweep.at);
      gain.gain.setValueAtTime(tone.volume, start);
      gain.gain.linearRampToValueAtTime(0, start + tone.duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + tone.duration);
    }
  } catch {}
}

const HIGH_SCORE_KEY = "devpick-404-hs";

function loadHighScore(): number {
  try {
    return parseInt(localStorage.getItem(HIGH_SCORE_KEY) || "0", 10) || 0;
  } catch {
    return 0;
  }
}

function saveHighScore(score: number) {
  try {
    if (score > loadHighScore()) localStorage.setItem(HIGH_SCORE_KEY, String(score));
  } catch {}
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

type BannerTone = "amber" | "go" | "scarlet";

const BANNER_CLASSES: Record<BannerTone, string> = {
  amber: "bg-amber text-coal",
  go: "bg-go text-coal",
  scarlet: "bg-scarlet text-coal",
};

function setBanner(state: GameState, text: string, tone: BannerTone, now: number) {
  state.bannerAt = now;
  state.bannerText = text;
  state.bannerTone = tone;
}

function getLevelTitle(level: number): string | null {
  let title: string | null = null;
  const levels = Object.keys(LEVEL_TITLES)
    .map(Number)
    .sort((a, b) => a - b);
  for (const minLevel of levels) {
    if (level >= minLevel) title = LEVEL_TITLES[minLevel];
  }
  return title;
}

function checkScoreEvents(state: GameState, now: number, getAudioContext: GetAudioContext) {
  const nextLevel = Math.floor(state.score / LEVEL_EVERY) + 1;
  if (nextLevel > state.level) {
    state.level = nextLevel;
    playSoundIfAvailable(getAudioContext, SOUNDS.levelUp);
    setBanner(state, LEVEL_TITLES[state.level] ?? `Level ${state.level}!`, "amber", now);
  }
  if (SCORE_MILESTONES[state.score]) {
    setBanner(state, SCORE_MILESTONES[state.score], "amber", now);
  }
}

function endGame(state: GameState, getAudioContext: GetAudioContext) {
  if (state.phase !== "playing") return;
  state.phase = "over";
  state.isNewHighScore = state.score > state.highScore;
  saveHighScore(state.score);
  state.highScore = Math.max(state.highScore, state.score);
  playSoundIfAvailable(getAudioContext, SOUNDS.gameOver);
  track("catcher_over", { score: state.score, level: state.level });
}

function catcherWidth(state: GameState, now: number): number {
  const isShrunk = now < state.shrinkUntil;
  if (state.mobile) return isShrunk ? MOBILE_CATCHER_W_SHRINK : MOBILE_CATCHER_W;
  return isShrunk ? CATCHER_W_SHRINK : CATCHER_W;
}

function catchRadius(state: GameState, now: number): number {
  const isShrunk = now < state.shrinkUntil;
  if (state.mobile) return isShrunk ? MOBILE_CATCH_RADIUS_SHRINK : MOBILE_CATCH_RADIUS;
  return isShrunk ? CATCH_RADIUS_SHRINK : CATCH_RADIUS;
}

interface FallingPackage {
  id: number;
  name: string;
  x: number;
  y: number;
  speed: number;
  type: PkgType;
}

interface GameState {
  phase: "ready" | "playing" | "over";
  score: number;
  lives: number;
  level: number;
  catcherX: number;
  packages: FallingPackage[];
  lastFrameAt: number;
  lastSpawnAt: number;
  nextPackageId: number;
  keys: Set<string>;
  lastCatch: number;
  highScore: number;
  isNewHighScore: boolean;
  shrinkUntil: number;
  konamiBuffer: string[];
  konamiActive: boolean;
  bannerAt: number;
  bannerText: string;
  bannerTone: BannerTone;
  mobile: boolean;
}

function createGameState(): GameState {
  return {
    phase: "ready",
    score: 0,
    lives: 3,
    level: 1,
    catcherX: 50,
    packages: [],
    lastFrameAt: 0,
    lastSpawnAt: 0,
    nextPackageId: 0,
    keys: new Set(),
    lastCatch: 0,
    highScore: 0,
    isNewHighScore: false,
    shrinkUntil: 0,
    konamiBuffer: [],
    konamiActive: false,
    bannerAt: 0,
    bannerText: "",
    bannerTone: "amber",
    mobile: false,
  };
}

export default function PackageCatcher() {
  const game = useRef(createGameState());
  const [, setRenderTick] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const animationFrame = useRef(0);
  const audioContext = useRef<AudioContext | null>(null);
  const rerender = useCallback(() => setRenderTick((tick) => tick + 1), []);
  const getAudioContext = useCallback(() => {
    if (!audioContext.current) audioContext.current = new AudioContext();
    return audioContext.current;
  }, []);

  useEffect(() => {
    return () => {
      const context = audioContext.current;
      audioContext.current = null;
      if (context && context.state !== "closed") void context.close().catch(() => {});
    };
  }, []);

  useEffect(() => {
    game.current.highScore = loadHighScore();
    rerender();
  }, [rerender]);

  useEffect(() => {
    if (expanded) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
  }, [expanded]);

  const loop = useCallback(
    (now: number) => {
      const state = game.current;
      if (state.phase !== "playing") return;

      const elapsed = state.lastFrameAt ? Math.min(now - state.lastFrameAt, 50) : 16;
      state.lastFrameAt = now;

      const width = catcherWidth(state, now);
      const minX = width / 2;
      const maxX = 100 - width / 2;
      state.catcherX = Math.max(minX, Math.min(maxX, state.catcherX));

      const step = 0.08 * elapsed;
      if (state.keys.has("ArrowLeft") || state.keys.has("a")) {
        state.catcherX = Math.max(minX, state.catcherX - step);
      }
      if (state.keys.has("ArrowRight") || state.keys.has("d")) {
        state.catcherX = Math.min(maxX, state.catcherX + step);
      }

      const spawnInterval = Math.max(450, 1400 - state.level * 120);
      if (now - state.lastSpawnAt > spawnInterval) {
        state.lastSpawnAt = now;
        const type = rollPkgType(state.level);
        const baseSpeed = 0.016 + state.level * 0.004;
        state.packages.push({
          id: state.nextPackageId++,
          name: pkgName(type),
          x: 4 + Math.random() * 78,
          y: -8,
          speed: baseSpeed * speedMult(type),
          type,
        });
      }

      const radius = catchRadius(state, now);
      const remaining: FallingPackage[] = [];
      for (const pkg of state.packages) {
        pkg.y += pkg.speed * elapsed;

        if (pkg.y >= CATCH_Y - 6 && pkg.y <= CATCH_Y + 5) {
          const center = pkg.x + 5;
          if (Math.abs(center - state.catcherX) < radius) {
            state.lastCatch = now;
            switch (pkg.type) {
              case "normal":
                state.score++;
                playSoundIfAvailable(getAudioContext, SOUNDS.catch);
                break;
              case "danger":
                state.lives--;
                playSoundIfAvailable(getAudioContext, SOUNDS.danger);
                setBanner(state, "MALWARE!", "scarlet", now);
                if (state.lives <= 0) endGame(state, getAudioContext);
                break;
              case "node_modules":
                state.score += 5;
                playSoundIfAvailable(getAudioContext, SOUNDS.nodeModules);
                setBanner(state, "+5 node_modules", "amber", now);
                break;
              case "leftpad":
                state.score++;
                state.shrinkUntil = now + SHRINK_DURATION;
                playSoundIfAvailable(getAudioContext, SOUNDS.leftpad);
                setBanner(state, "LEFT-PAD!", "amber", now);
                break;
              case "golden": {
                const maxLives = state.konamiActive ? 9 : 5;
                if (state.lives < maxLives) state.lives++;
                playSoundIfAvailable(getAudioContext, SOUNDS.golden);
                setBanner(state, "+1 ♥", "go", now);
                break;
              }
            }
            checkScoreEvents(state, now, getAudioContext);
            continue;
          }
        }

        if (pkg.y > 105) {
          switch (pkg.type) {
            case "danger":
              state.score += 2;
              playSoundIfAvailable(getAudioContext, SOUNDS.dodge);
              setBanner(state, "Dodged! +2", "go", now);
              checkScoreEvents(state, now, getAudioContext);
              break;
            case "golden":
              break;
            default:
              state.lives--;
              playSoundIfAvailable(getAudioContext, SOUNDS.miss);
              if (state.lives <= 0) endGame(state, getAudioContext);
              break;
          }
          continue;
        }

        remaining.push(pkg);
      }
      state.packages = remaining;

      rerender();
      if (state.phase === "playing") animationFrame.current = requestAnimationFrame(loop);
    },
    [rerender, getAudioContext]
  );

  const start = useCallback(() => {
    const highScore = Math.max(loadHighScore(), game.current.highScore);
    const konamiActive = game.current.konamiActive;
    const mobile = (area.current?.clientWidth || 600) < 500;
    Object.assign(game.current, createGameState(), {
      phase: "playing" as const,
      highScore,
      konamiActive,
      lives: konamiActive ? 9 : 3,
      mobile,
    });
    if (mobile) setExpanded(true);
    rerender();
    track("catcher_start");
    animationFrame.current = requestAnimationFrame(loop);
  }, [loop, rerender]);

  const collapse = useCallback(() => {
    setExpanded(false);
    game.current.phase = "ready";
    cancelAnimationFrame(animationFrame.current);
    rerender();
  }, [rerender]);

  useEffect(() => {
    const isGameTarget = (target: EventTarget | null) =>
      target === document.body || target === area.current;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isGameTarget(e.target)) return;

      const state = game.current;
      state.konamiBuffer.push(e.key);
      if (state.konamiBuffer.length > KONAMI_SEQ.length) state.konamiBuffer.shift();
      if (
        !state.konamiActive &&
        state.konamiBuffer.length === KONAMI_SEQ.length &&
        state.konamiBuffer.every((key, index) => key === KONAMI_SEQ[index])
      ) {
        state.konamiActive = true;
        if (state.phase === "playing") state.lives = 9;
        setBanner(state, "CHEAT ACTIVATED", "amber", performance.now());
        playSoundIfAvailable(getAudioContext, SOUNDS.konami);
        rerender();
        if (state.phase !== "playing") setTimeout(rerender, BANNER_DURATION);
      }

      if ((e.key === " " || e.key === "Enter") && state.phase !== "playing") {
        e.preventDefault();
        start();
        return;
      }
      state.keys.add(e.key);
    };
    const onKeyUp = (e: KeyboardEvent) => game.current.keys.delete(e.key);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      cancelAnimationFrame(animationFrame.current);
    };
  }, [start, rerender, getAudioContext]);

  const moveCatcherTo = useCallback((clientX: number) => {
    const state = game.current;
    if (state.phase !== "playing" || !area.current) return false;
    const rect = area.current.getBoundingClientRect();
    const percent = ((clientX - rect.left) / rect.width) * 100;
    const width = catcherWidth(state, performance.now());
    state.catcherX = Math.max(width / 2, Math.min(100 - width / 2, percent));
    return true;
  }, []);

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (moveCatcherTo(e.clientX)) rerender();
    },
    [moveCatcherTo, rerender]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      area.current?.setPointerCapture(e.pointerId);
      moveCatcherTo(e.clientX);
    },
    [moveCatcherTo]
  );

  const state = game.current;
  const now = performance.now();
  const catchGlow = state.lastFrameAt - state.lastCatch < 150;
  const isShrunk = state.phase === "playing" && now < state.shrinkUntil;
  const width = catcherWidth(state, now);
  const bannerVisible = state.bannerAt > 0 && now - state.bannerAt < BANNER_DURATION;
  const bannerClass = BANNER_CLASSES[state.bannerTone];
  const levelTitle = getLevelTitle(state.level);

  return (
    <div className={expanded ? "fixed inset-0 z-50" : "mx-auto w-full max-w-3xl"}>
      <div
        ref={area}
        tabIndex={0}
        role="group"
        aria-label="Package catcher game. Press Enter or Space to start, arrow keys to move."
        className={`dark relative select-none overflow-hidden bg-coal border border-rule-dark outline-none focus-visible:border-amber ${
          expanded ? "h-full w-full" : "aspect-[16/9] sm:aspect-[8/5]"
        }`}
        style={{ touchAction: "none" }}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onClick={() => state.phase !== "playing" && start()}
      >
        {expanded && (
          <button
            type="button"
            aria-label="Exit game"
            className="absolute right-3 top-3 z-30 border border-bone bg-coal px-2.5 py-1 type-mono text-[11px] text-mute-dark hover:bg-bone hover:text-coal"
            onClick={(e) => {
              e.stopPropagation();
              collapse();
            }}
          >
            ✕
          </button>
        )}

        {state.phase === "playing" && (
          <div className="absolute left-3 top-3 z-10 flex gap-2">
            <span className="border border-amber bg-coal px-2.5 py-1 type-mono-strong text-[11px] text-amber sm:py-0.5">
              {"⭐ "}
              {state.score}
            </span>
            <span className="border border-bone bg-coal px-2.5 py-1 type-mono-strong text-[11px] text-bone sm:py-0.5">
              Lv {state.level}
            </span>
            <span className="border border-scarlet bg-coal px-2.5 py-1 type-mono-strong text-[11px] text-scarlet sm:py-0.5">
              {state.lives > 5
                ? `♥ ${state.lives}`
                : `${"♥".repeat(Math.max(0, state.lives))}${"♡".repeat(Math.max(0, 3 - state.lives))}`}
            </span>
          </div>
        )}

        {state.phase === "playing" &&
          state.packages.map((pkg) => {
            const style = pkgStyle(pkg.type);
            return (
              <div
                key={pkg.id}
                className={`absolute whitespace-nowrap border ${style.border} ${style.bg} px-2 py-1 type-mono text-[11px] text-bone`}
                style={{ left: `${pkg.x}%`, top: `${pkg.y}%` }}
              >
                {style.icon} {pkg.name}
              </div>
            );
          })}

        {state.phase === "playing" && (
          <div
            className={`absolute flex h-10 items-center justify-center border-2 bg-amber/10 sm:h-8 ${
              isShrunk
                ? "animate-pulse border-amber shadow-[0_0_14px_rgba(217,124,46,0.45)]"
                : catchGlow
                  ? "border-amber shadow-[0_0_18px_rgba(217,124,46,0.65)]"
                  : "border-amber"
            }`}
            style={{
              left: `${state.catcherX - width / 2}%`,
              top: `${CATCH_Y}%`,
              width: `${width}%`,
            }}
          >
            <span className="type-mono-strong text-[12px] text-go sm:text-[11px]">{"> _"}</span>
          </div>
        )}

        {bannerVisible && state.phase === "playing" && (
          <div className="absolute left-1/2 top-1/3 z-20 -translate-x-1/2 animate-bounce">
            <span
              className={`${bannerClass} px-4 py-1.5 type-mono-strong text-[12px] shadow-[0_4px_18px_rgba(19,22,26,0.55)]`}
            >
              {state.bannerText}
            </span>
          </div>
        )}

        {state.phase === "ready" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 sm:gap-4">
            {bannerVisible && (
              <div className="animate-bounce">
                <span
                  className={`${bannerClass} px-3 py-1 type-mono-strong text-[11px] sm:px-4 sm:py-1.5 sm:text-[12px] shadow-[0_4px_16px_rgba(19,22,26,0.5)]`}
                >
                  {state.bannerText}
                </span>
              </div>
            )}
            <div className="text-2xl sm:text-6xl" aria-hidden="true">
              📦
            </div>
            <p className="type-mono text-[11px] text-mute-dark sm:text-[12px]">Tap to start</p>
            <p className="hidden type-mono text-[11px] text-mute-dark sm:block">
              Drag or ← → to move
            </p>
            {state.highScore > 0 && (
              <p className="type-mono text-[10px] text-amber sm:text-[11px]">
                Best: {state.highScore}
              </p>
            )}
          </div>
        )}

        {state.phase === "over" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-coal">
            {bannerVisible && (
              <div className="animate-bounce">
                <span
                  className={`${bannerClass} px-4 py-1.5 type-mono-strong text-[12px] shadow-[0_4px_18px_rgba(19,22,26,0.55)]`}
                >
                  {state.bannerText}
                </span>
              </div>
            )}
            <p className="type-mono-strong text-[18px] text-scarlet sm:text-[20px]">
              npm ERR! build failed
            </p>
            <p className="type-body text-[13px] text-mute-dark">
              Level {state.level}
              {levelTitle ? ` · ${levelTitle}` : ""} · Caught{" "}
              <span className="type-mono-strong text-amber">{state.score}</span> package
              {state.score !== 1 ? "s" : ""}
            </p>
            {state.konamiActive && <p className="type-mono text-[11px] text-amber">konami mode</p>}
            {state.isNewHighScore ? (
              <p className="type-mono text-[11px] text-amber">New high score!</p>
            ) : (
              state.highScore > 0 && (
                <p className="type-mono text-[11px] text-mute-dark">Best: {state.highScore}</p>
              )
            )}
            <div className="mt-2 flex gap-3">
              <button
                type="button"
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
                  type="button"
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

        {state.phase === "playing" && (
          <p className="absolute bottom-1.5 w-full text-center type-mono text-[11px] text-mute-dark sm:text-[10px]">
            Catch the falling packages!
          </p>
        )}
      </div>
    </div>
  );
}
