import { appendFileSync } from "fs";

export function writeStepSummary(markdown: string): void {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  appendFileSync(path, markdown.replace(/^\n+/, "") + "\n");
}

export function writeStepOutput(name: string, value: string): void {
  const path = process.env.GITHUB_OUTPUT;
  if (!path) return;
  appendFileSync(path, `${name}=${value}\n`);
}

export function emitWarningAnnotation(message: string): void {
  process.stdout.write(`::warning::${message}\n`);
}
