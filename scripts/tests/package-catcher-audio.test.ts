import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(scriptDir, "../../src/components/PackageCatcher.tsx"), "utf8");

assert.equal(
  /let\s+audioCtx\s*:\s*AudioContext\s*\|\s*null/.test(source),
  false,
  "PackageCatcher must not store AudioContext in module scope"
);

assert.doesNotMatch(source, /function\s+ac\s*\(\s*\)/);
assert.match(source, /useRef<AudioContext \| null>\(null\)/);
assert.match(source, /getAudioContext/);
assert.match(source, /Math\.min\(now - state\.lastFrameAt, 50\)/);
