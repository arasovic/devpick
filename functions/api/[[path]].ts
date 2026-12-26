import { handleFeedbackRequest, type Env } from "../lib/feedback";
import { getAnalyticsForwardingDecision } from "../lib/analytics-filter";
import { readBoundedBody } from "../lib/bounded-body";

const UMAMI_SCRIPT_URL = "https://cloud.umami.is/script.js";
const UMAMI_SEND_URL = "https://gateway.umami.is/api/send";
const MAX_ANALYTICS_BODY_BYTES = 16 * 1024;

interface RouteContext {
  request: Request;
  params: { path?: string | string[] };
  env: Env;
}

export const onRequest = async ({ request, params, env }: RouteContext): Promise<Response> => {
  const segments = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  const path = segments.join("/");

  if (path === "feedback") {
    return handleFeedbackRequest(request, env);
  }

  let upstreamUrl: string | null = null;
  if (path === "script.js" && request.method === "GET") {
    upstreamUrl = UMAMI_SCRIPT_URL;
  } else if (path === "send" && request.method === "POST") {
    upstreamUrl = UMAMI_SEND_URL;
  }

  if (!upstreamUrl) {
    return new Response("Not Found", { status: 404 });
  }

  const headers = new Headers();
  const ua = request.headers.get("user-agent");
  if (ua) headers.set("user-agent", ua);
  const lang = request.headers.get("accept-language");
  if (lang) headers.set("accept-language", lang);
  const ct = request.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-forwarded-for", ip);

  let body: string | undefined;
  if (request.method === "POST") {
    const boundedBody = await readBoundedBody(request, MAX_ANALYTICS_BODY_BYTES);
    if (!boundedBody) return new Response("Payload Too Large", { status: 413 });
    body = await boundedBody.text();
  }

  if (upstreamUrl === UMAMI_SEND_URL && body !== undefined) {
    const decision = getAnalyticsForwardingDecision(request, body);
    if (!decision.forward) {
      return new Response(null, {
        status: 204,
        headers: {
          "cache-control": "no-store",
          "x-devpick-analytics-filter": decision.reason ?? "filtered",
        },
      });
    }
  }

  const upstreamRequest = new Request(upstreamUrl, {
    method: request.method,
    headers,
    body,
  });

  try {
    const upstreamResponse = await fetch(upstreamRequest);
    const respHeaders = new Headers(upstreamResponse.headers);
    respHeaders.delete("set-cookie");
    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: respHeaders,
    });
  } catch {
    return new Response("Upstream error", { status: 502 });
  }
};
