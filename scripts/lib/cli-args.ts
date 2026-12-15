export function parsePositiveInteger(value: string | undefined, source: string): number {
  const parsed = value && /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${source} must be a positive integer`);
  }
  return parsed;
}

export function parseNamesArgument(args: string[]): string[] | null {
  if (args.includes("--names")) throw new Error("--names requires a value: use --names=a,b");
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
  if (!names) return null;
  if (names.length === 0) throw new Error("--names must include at least one package");
  return new Set(names);
}
