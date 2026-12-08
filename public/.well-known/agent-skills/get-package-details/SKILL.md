---
name: get-package-details
description: Get a full package profile with metrics, AI guidance, categories, and related comparisons.
---

# get-package-details

## What It Does

Get a full package profile with metrics, AI guidance, categories, and related comparisons.

## MCP Transport

- Endpoint: `https://dp-mcp.arasmehmet.com/mcp`
- Transport: `streamable-http`
- Tool name: `get-package-details`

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
    "name": "get-package-details",
    "arguments": {
      "name": "vite"
    }
  }
}
```

## Example Output

```json
{
  "name": "vite",
  "categories": [],
  "relatedComparisons": []
}
```

## Rate Limits

No public rate limit is published in Phase 3.
