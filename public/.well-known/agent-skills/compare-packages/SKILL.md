---
name: compare-packages
description: Compare two npm packages side-by-side with metrics and a devpick verdict when available.
---

# compare-packages

## What It Does

Compare two npm packages side-by-side with metrics and a devpick verdict when available.

## MCP Transport

- Endpoint: `https://dp-mcp.arasmehmet.com/mcp`
- Transport: `streamable-http`
- Tool name: `compare-packages`

## Input Schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "packageA": {
      "type": "string",
      "minLength": 1,
      "maxLength": 255
    },
    "packageB": {
      "type": "string",
      "minLength": 1,
      "maxLength": 255
    }
  },
  "required": [
    "packageA",
    "packageB"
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
    "name": "compare-packages",
    "arguments": {
      "packageA": "redux",
      "packageB": "zustand"
    }
  }
}
```

## Example Output

```json
{
  "packageA": "redux",
  "packageB": "zustand",
  "comparisonAvailable": true
}
```

## Rate Limits

No public rate limit is published in Phase 3.
