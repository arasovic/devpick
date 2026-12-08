---
name: get-trending
description: List trending packages globally or within a devpick category.
---

# get-trending

## What It Does

List trending packages globally or within a devpick category.

## MCP Transport

- Endpoint: `https://dp-mcp.arasmehmet.com/mcp`
- Transport: `streamable-http`
- Tool name: `get-trending`

## Input Schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "category": {
      "type": "string",
      "minLength": 1,
      "maxLength": 255
    },
    "limit": {
      "default": 10,
      "type": "integer",
      "minimum": 1,
      "maximum": 30
    }
  }
}
```

## Example Invocation

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "get-trending",
    "arguments": {
      "category": "state-management",
      "limit": 10
    }
  }
}
```

## Example Output

```json
{
  "category": "state-management",
  "packages": []
}
```

## Rate Limits

No public rate limit is published in Phase 3.
