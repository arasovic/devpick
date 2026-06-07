# devpick MCP Worker

Phase 2 MCP Worker for `https://mcp.devpick.co/mcp`.

## Tools

- `search-packages`
- `compare-packages`
- `get-package-stats`
- `get-trending`
- `get-package-details`

## Local setup

Create `workers/mcp/.dev.vars` with:

```sh
DATABASE_URL=postgresql://...
```

Run the Worker:

```sh
pnpm --filter @devpick/mcp dev
```

Use MCP Inspector with Streamable HTTP and URL:

```text
http://localhost:8787/mcp
```

Protocol initialize smoke:

```sh
curl -i http://localhost:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0.0.1"}}}'
```

Tool list smoke:

```sh
curl -i http://localhost:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
```

Tool call smoke:

```sh
curl -i http://localhost:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"search-packages","arguments":{"query":"redux","limit":5}}}'
```

## Deploy

Set the production secret:

```sh
pnpm --filter @devpick/mcp exec wrangler secret put DATABASE_URL
```

Deploy:

```sh
pnpm --filter @devpick/mcp run deploy
```

The package deploy script runs `wrangler deploy`.

`workers/mcp/wrangler.toml` binds the Worker to `mcp.devpick.co/*` in the `devpick.co` zone. If route binding is unavailable, configure Cloudflare DNS for `mcp` in the same zone and redeploy.

Production smoke:

```sh
curl -i https://mcp.devpick.co/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```
