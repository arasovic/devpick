import { createMcpHandler } from "agents/mcp/server";
import { createWorkerFetch } from "./fetch-handler";

export default {
  fetch: createWorkerFetch(createMcpHandler),
};
