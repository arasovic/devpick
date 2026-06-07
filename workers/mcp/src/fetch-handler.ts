import { createNeonMcpDataSource } from "./data";
import { createMcpDb } from "./db";
import type { Env } from "./env";
import { requireDatabaseUrl } from "./env";
import { createHealthDocument } from "./metadata";
import { createOpenApiDocument } from "./openapi";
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
    if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }));

    const url = new URL(request.url);
    if (url.pathname === "/health") return withCors(jsonResponse(createHealthDocument(), request));
    if (url.pathname === "/.well-known/openapi.json") {
      return withCors(jsonResponse(createOpenApiDocument(), request));
    }

    const db = createMcpDb(requireDatabaseUrl(env));
    const server = createServer(createNeonMcpDataSource(db));
    const response = await createMcpHandler(server, { route: MCP_ROUTE })(request, env, ctx);
    return withCors(response);
  };
}

function jsonResponse(value: unknown, request: Request): Response {
  return new Response(request.method === "HEAD" ? null : `${JSON.stringify(value, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Accept, MCP-Protocol-Version");
  headers.set("Access-Control-Max-Age", "86400");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
