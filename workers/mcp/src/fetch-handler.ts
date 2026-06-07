import { createNeonMcpDataSource } from "./data";
import { createMcpDb } from "./db";
import type { Env } from "./env";
import { requireDatabaseUrl } from "./env";
import { createServer, MCP_ROUTE } from "./server";

type McpRequestHandler<TContext> = (
  request: Request,
  env: Env,
  ctx: TContext
) => Response | Promise<Response>;

type McpHandlerFactory<TContext> = (
  server: ReturnType<typeof createServer>,
  options: { route: string }
) => McpRequestHandler<TContext>;

export function createWorkerFetch<TContext>(createMcpHandler: McpHandlerFactory<TContext>) {
  return async function fetch(request: Request, env: Env, ctx: TContext): Promise<Response> {
    const db = createMcpDb(requireDatabaseUrl(env));
    const server = createServer(createNeonMcpDataSource(db));
    return createMcpHandler(server, { route: MCP_ROUTE })(request, env, ctx);
  };
}
