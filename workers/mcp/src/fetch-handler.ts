import type { McpServerFactory } from "@modelcontextprotocol/server";
import type { CreateMcpHandlerOptions } from "agents/mcp/server";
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
  serverFactory: McpServerFactory,
  options: CreateMcpHandlerOptions
) => McpRequestHandler<TContext>;

export function createWorkerFetch<TContext>(createMcpHandler: McpHandlerFactory<TContext>) {
  return async function fetch(request: Request, env: Env, ctx: TContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      if (request.method === "OPTIONS") return withPublicCors(new Response(null, { status: 204 }));
      return withPublicCors(jsonResponse(createHealthDocument(), request));
    }
    if (url.pathname === "/.well-known/openapi.json") {
      if (request.method === "OPTIONS") return withPublicCors(new Response(null, { status: 204 }));
      return withPublicCors(jsonResponse(createOpenApiDocument(), request));
    }

    const serverFactory = () => {
      const db = createMcpDb(requireDatabaseUrl(env));
      return createServer(createNeonMcpDataSource(db));
    };
    const handler = createMcpHandler(serverFactory, {
      route: MCP_ROUTE,
      legacy: "stateless",
      allowedHostnames: ["dp-mcp.arasmehmet.com", "localhost", "127.0.0.1"],
      allowedOriginHostnames: [
        "dp.arasmehmet.com",
        "dp-mcp.arasmehmet.com",
        "claude.ai",
        "claude.com",
        "localhost",
        "127.0.0.1",
      ],
    });
    return handler(request, env, ctx);
  };
}

function jsonResponse(value: unknown, request: Request): Response {
  return new Response(request.method === "HEAD" ? null : `${JSON.stringify(value, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function withPublicCors(response: Response): Response {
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
