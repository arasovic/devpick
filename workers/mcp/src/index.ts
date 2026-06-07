import { createMcpHandler } from "agents/mcp";
import type { Env } from "./env";
import { createWorkerFetch } from "./fetch-handler";

export default {
  fetch: createWorkerFetch(createMcpHandler),
} satisfies ExportedHandler<Env>;
