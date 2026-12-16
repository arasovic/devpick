import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createWorkerFetch } from "../../workers/mcp/src/fetch-handler";
import { createServer, MCP_ROUTE } from "../../workers/mcp/src/server";
import { toolNames } from "../../workers/mcp/src/tool-definitions";

assert.equal(existsSync("pnpm-workspace.yaml"), true);
assert.equal(existsSync("workers/mcp/package.json"), true);
assert.equal(existsSync("workers/mcp/tsconfig.json"), true);
assert.equal(existsSync("workers/mcp/wrangler.toml"), true);
assert.equal(existsSync("workers/mcp/.dev.vars.example"), true);
assert.equal(existsSync("workers/mcp/README.md"), true);

const workspace = readFileSync("pnpm-workspace.yaml", "utf8");
assert.match(workspace, /workers\/mcp/);

const workerPackage = JSON.parse(readFileSync("workers/mcp/package.json", "utf8"));
assert.equal(workerPackage.name, "@devpick/mcp");
assert.equal(workerPackage.private, true);
assert.equal(workerPackage.dependencies["@modelcontextprotocol/sdk"], "1.32.1");
assert.equal(workerPackage.dependencies["@modelcontextprotocol/server"], "2.3.1");
assert.equal(workerPackage.dependencies.agents, "0.28.1");
assert.equal(workerPackage.dependencies.zod, "^4.6.6");

const wranglerConfig = readFileSync("workers/mcp/wrangler.toml", "utf8");
assert.match(wranglerConfig, /name = "devpick-mcp"/);
assert.match(wranglerConfig, /main = "src\/index\.ts"/);
assert.match(wranglerConfig, /compatibility_date = "2026-06-07"/);
assert.match(wranglerConfig, /nodejs_compat/);
assert.match(wranglerConfig, /pattern = "dp-mcp\.arasmehmet\.com"/);
assert.match(wranglerConfig, /custom_domain = true/);
assert.match(wranglerConfig, /\[\[ratelimits\]\]\nname = "MCP_RATE_LIMITER"/);
assert.match(wranglerConfig, /limit = 300\n\s*period = 60\n/);

const readme = readFileSync("workers/mcp/README.md", "utf8");
assert.match(readme, /https:\/\/dp-mcp\.arasmehmet\.com\/mcp/);
assert.match(readme, /wrangler secret put DATABASE_URL/);
assert.match(readme, /wrangler deploy/);
assert.doesNotMatch(readme, /agent-skills|server-card|api-catalog|OAuth|OIDC/);

const devVarsExample = readFileSync("workers/mcp/.dev.vars.example", "utf8");
assert.match(devVarsExample, /^DATABASE_URL=$/m);

const indexSource = readFileSync("workers/mcp/src/index.ts", "utf8");
assert.match(indexSource, /createMcpHandler/);
assert.match(indexSource, /agents\/mcp\/server/);
assert.match(indexSource, /createWorkerFetch/);

const dataSource = readFileSync("workers/mcp/src/data.ts", "utf8");
assert.match(dataSource, /TRENDING_CANDIDATE_LIMIT = 200/);
assert.match(dataSource, /RELATED_COMPARISON_LIMIT = 20/);
assert.match(dataSource, /limit\(TRENDING_CANDIDATE_LIMIT\)/);
assert.match(dataSource, /limit\(RELATED_COMPARISON_LIMIT\)/);

assert.equal(MCP_ROUTE, "/mcp");
assert.deepEqual(toolNames, [
  "search-packages",
  "compare-packages",
  "get-package-stats",
  "get-trending",
  "get-package-details",
]);

const server = createServer({
  async searchPackages() {
    return [];
  },
  async comparePackages() {
    throw new Error("not used");
  },
  async getPackageStats() {
    throw new Error("not used");
  },
  async getTrending() {
    return [];
  },
  async getPackageDetails() {
    throw new Error("not used");
  },
});

assert.equal(typeof server.registerTool, "function");

const request = new Request("https://dp-mcp.arasmehmet.com/mcp", { method: "POST" });
const env = {
  DATABASE_URL: "postgresql://user:pass@example.com:5432/devpick",
};
const ctx = {
  waitUntil() {},
  passThroughOnException() {},
};

let handlerRoute: string | undefined;
let handlerRequest: Request | undefined;
let handlerEnv: unknown;
let handlerCtx: unknown;
const fetch = createWorkerFetch((createdServer, options) => {
  assert.equal(typeof createdServer, "function");
  handlerRoute = options.route;
  assert.equal(options.legacy, "stateless");
  assert.deepEqual(options.allowedHostnames, ["dp-mcp.arasmehmet.com", "localhost", "127.0.0.1"]);
  assert.deepEqual(options.allowedOriginHostnames, [
    "dp.arasmehmet.com",
    "dp-mcp.arasmehmet.com",
    "claude.ai",
    "claude.com",
    "localhost",
    "127.0.0.1",
  ]);
  return async (nextRequest, nextEnv, nextCtx) => {
    const serverInstance = await createdServer({} as never);
    assert.equal("registerTool" in serverInstance, true);
    handlerRequest = nextRequest;
    handlerEnv = nextEnv;
    handlerCtx = nextCtx;
    return Response.json({ ok: true, route: options.route });
  };
});

const response = await fetch(request, env, ctx as never);
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), { ok: true, route: "/mcp" });
assert.equal(handlerRoute, "/mcp");
assert.equal(handlerRequest, request);
assert.equal(handlerEnv, env);
assert.equal(handlerCtx, ctx);
await assert.rejects(() => fetch(request, {} as never, ctx as never), /DATABASE_URL/);

const rpcBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", { method: "POST", body: rpcBody }),
  env,
  ctx as never
);
assert.equal(await handlerRequest?.text(), rpcBody);

handlerRequest = undefined;
const oversized = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", {
    method: "POST",
    body: "x".repeat(64 * 1024 + 1),
  }),
  env,
  ctx as never
);
assert.equal(oversized.status, 413);
assert.equal(handlerRequest, undefined);

const batch = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", { method: "POST", body: ` \n[${rpcBody}]` }),
  env,
  ctx as never
);
assert.equal(batch.status, 400);
assert.equal(batch.headers.get("access-control-allow-origin"), "*");
assert.equal((await batch.json()).error.code, -32600);
assert.equal(handlerRequest, undefined);

const limiterKeys: string[] = [];
const limitedEnv = {
  DATABASE_URL: env.DATABASE_URL,
  MCP_RATE_LIMITER: {
    async limit({ key }: { key: string }) {
      limiterKeys.push(key);
      return { success: false };
    },
  },
};
const limited = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.7" },
    body: rpcBody,
  }),
  limitedEnv,
  ctx as never
);
assert.equal(limited.status, 429);
assert.equal(limited.headers.get("access-control-allow-origin"), "*");
assert.deepEqual(limiterKeys, ["203.0.113.7"]);
assert.equal(handlerRequest, undefined);

const healthUnderLimit = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/health"),
  limitedEnv,
  ctx as never
);
assert.equal(healthUnderLimit.status, 200);
assert.equal(limiterKeys.length, 1);

for (const ip of ["2001:db8:1:2::a", "2001:db8:1:2:ffff:0:0:b"]) {
  await fetch(
    new Request("https://dp-mcp.arasmehmet.com/mcp", {
      method: "POST",
      headers: { "cf-connecting-ip": ip },
      body: rpcBody,
    }),
    limitedEnv,
    ctx as never
  );
}
assert.deepEqual(limiterKeys.slice(1), ["2001:db8:1:2::/64", "2001:db8:1:2::/64"]);
