# devpick MCP Worker

Cloudflare Worker that serves the devpick MCP server (Streamable HTTP) at `https://dp-mcp.arasmehmet.com/mcp`. It reads package data from the same Neon database as the site.

## Tools

- `search-packages`
- `compare-packages`
- `get-package-stats`
- `get-trending`
- `get-package-details`

## Local setup

Copy `workers/mcp/.dev.vars.example` to `workers/mcp/.dev.vars` and set `DATABASE_URL` to your Neon connection string.

Run the Worker:

```sh
pnpm --filter @devpick/mcp dev
```

Use MCP Inspector with Streamable HTTP and URL:

```text
http://localhost:8787/mcp
```

MCP 2026-07-28 discovery smoke:

```sh
curl -i http://localhost:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: server/discover" \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"0.0.1"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

MCP 2026-07-28 tool list smoke:

```sh
curl -i http://localhost:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: tools/list" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"0.0.1"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

Legacy compatibility initialize smoke:

```sh
curl -i http://localhost:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":3,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"curl","version":"0.0.1"}}}'
```

MCP 2026-07-28 tool call smoke:

```sh
curl -i http://localhost:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: tools/call" \
  -H "Mcp-Name: search-packages" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"search-packages","arguments":{"query":"redux","limit":5},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"0.0.1"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

The Worker uses the SDK v2 stateless handler with legacy stateless compatibility. It accepts
browser Origins from devpick, Claude and localhost. It accepts the Host `dp-mcp.arasmehmet.com`
and, for local development, `localhost` and `127.0.0.1`. Non-browser MCP clients without an
Origin header are accepted.

The Worker also serves `GET /health` and `GET /.well-known/openapi.json`.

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

`workers/mcp/wrangler.toml` attaches the Worker to the custom domain `dp-mcp.arasmehmet.com`. Cloudflare creates the DNS record and certificate on deploy.

Production discovery smoke:

```sh
curl -i https://dp-mcp.arasmehmet.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: server/discover" \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"0.0.1"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```
