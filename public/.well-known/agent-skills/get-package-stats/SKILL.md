---
name: get-package-stats
description: Get npm, GitHub, bundle, status, and monthly download metrics for a package.
---

# get-package-stats

## What It Does

Get npm, GitHub, bundle, status, and monthly download metrics for a package.

## MCP Transport

- Endpoint: `https://dp-mcp.arasmehmet.com/mcp`
- Transport: `streamable-http`
- Tool name: `get-package-stats`

## Input Schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 255
    }
  },
  "required": [
    "name"
  ]
}
```

## Example Invocation

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "get-package-stats",
    "arguments": {
      "name": "react"
    }
  }
}
```

## Example Output

```json
{
  "name": "react",
  "weeklyDownloads": 25000000,
  "status": "active"
}
```

## Rate Limits

No public rate limit is published in Phase 3.
