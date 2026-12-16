import type { McpServerFactory } from "@modelcontextprotocol/server";
import type { CreateMcpHandlerOptions } from "agents/mcp/server";
import { readBoundedBody } from "../../../functions/lib/bounded-body";
import { rateLimitKey } from "../../../functions/lib/feedback-store";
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

const MAX_REQUEST_BODY_BYTES = 64 * 1024;
const PUBLIC_DOCUMENT_METHODS = "GET, HEAD, OPTIONS";

const publicDocuments: Record<string, () => unknown> = {
  "/health": createHealthDocument,
  "/.well-known/openapi.json": createOpenApiDocument,
};

export function createWorkerFetch<TContext>(createMcpHandler: McpHandlerFactory<TContext>) {
  return async function fetch(request: Request, env: Env, ctx: TContext): Promise<Response> {
    const createDocument = publicDocuments[new URL(request.url).pathname];
    if (createDocument) return withPublicCors(publicDocumentResponse(request, createDocument));

    const rateLimit =
      request.method === "POST" &&
      (await env.MCP_RATE_LIMITER?.limit({
        key: rateLimitKey(request.headers.get("cf-connecting-ip") ?? ""),
      }));
    if (rateLimit && !rateLimit.success) return jsonRpcError(429, -32000, "Too many requests");

    const boundedRequest = await withBoundedBody(request);
    if (boundedRequest instanceof Response) return boundedRequest;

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
    return handler(boundedRequest, env, ctx);
  };
}

function publicDocumentResponse(request: Request, createDocument: () => unknown): Response {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: PUBLIC_DOCUMENT_METHODS } });
  }
  return new Response(
    request.method === "HEAD" ? null : `${JSON.stringify(createDocument(), null, 2)}\n`,
    { headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

async function withBoundedBody(request: Request): Promise<Request | Response> {
  if (request.method !== "POST" || !request.body) return request;
  const body = await readBoundedBody(request, MAX_REQUEST_BODY_BYTES);
  if (!body) return jsonRpcError(413, -32600, "Request body too large");
  if ((await body.text()).trimStart().startsWith("[")) {
    return jsonRpcError(400, -32600, "Batch requests are not supported");
  }
  return new Request(request, { body });
}

function jsonRpcError(status: number, code: number, message: string): Response {
  return withPublicCors(
    Response.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status })
  );
}

function withPublicCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", PUBLIC_DOCUMENT_METHODS);
  headers.set("Access-Control-Allow-Headers", "Content-Type, Accept, MCP-Protocol-Version");
  headers.set("Access-Control-Max-Age", "86400");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
