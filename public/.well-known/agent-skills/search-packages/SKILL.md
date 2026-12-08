---
name: search-packages
description: Search npm packages indexed by devpick by name or description.
---

# search-packages

## What It Does

Search npm packages indexed by devpick by name or description.

## MCP Transport

- Endpoint: `https://dp-mcp.arasmehmet.com/mcp`
- Transport: `streamable-http`
- Tool name: `search-packages`

## Input Schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "query": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "limit": {
      "default": 10,
      "type": "integer",
      "minimum": 1,
      "maximum": 50
    }
  },
  "required": [
    "query"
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
    "name": "search-packages",
    "arguments": {
      "query": "redux",
      "limit": 5
    }
  }
}
```

## Example Output

```json
{
  "count": 1,
  "packages": [
    {
      "name": "redux",
      "weeklyDownloads": 10000000
    }
  ]
}
```

## Rate Limits

No public rate limit is published in Phase 3.
