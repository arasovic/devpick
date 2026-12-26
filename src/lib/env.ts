export function requireEnv(name: string, env: Record<string, string | undefined> = process.env) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} environment variable is required`);
  return value;
}
