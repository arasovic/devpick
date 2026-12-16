export interface Env {
  DATABASE_URL?: string;
  MCP_RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export function requireDatabaseUrl(env: Env): string {
  const value = env.DATABASE_URL?.trim();
  if (!value) throw new Error("DATABASE_URL environment variable is required");
  return value;
}
