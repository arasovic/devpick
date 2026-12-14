import assert from "node:assert/strict";
import { emitWarningAnnotation } from "../lib/step-summary";

const written: string[] = [];
const originalWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = ((chunk: string) => {
  written.push(chunk);
  return true;
}) as typeof process.stdout.write;
try {
  emitWarningAnnotation("100% done\r\n::error::forged");
} finally {
  process.stdout.write = originalWrite;
}

assert.deepEqual(written, ["::warning::100%25 done%0D%0A::error::forged\n"]);
