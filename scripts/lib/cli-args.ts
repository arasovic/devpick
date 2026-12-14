export function parsePositiveInteger(value: string | undefined, source: string): number {
  const parsed = value && /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${source} must be a positive integer`);
  }
  return parsed;
}

export function parseNamesArgument(args: string[]): string[] | null {
  const namesArgument = args.find((argument) => argument.startsWith("--names="));
  if (!namesArgument) return null;
  return namesArgument
    .slice("--names=".length)
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

export function parseNamesFilter(args: string[]): Set<string> | null {
  const names = parseNamesArgument(args);
  return names && names.length > 0 ? new Set(names) : null;
}
