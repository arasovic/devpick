import { appendFileSync } from "fs";

export function writeStepSummary(markdown: string): void {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  appendFileSync(path, markdown.replace(/^\n+/, "") + "\n");
}

export function emitWarningAnnotation(message: string): void {
  process.stdout.write(`::warning::${message}\n`);
}
