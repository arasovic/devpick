export interface Env {
  DATABASE_URL?: string;
}

export function requireDatabaseUrl(env: Env): string {
  const value = env.DATABASE_URL?.trim();
  if (!value) throw new Error("DATABASE_URL environment variable is required");
  return value;
}
