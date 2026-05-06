import { handleFeedbackRequest, type Env } from "../lib/feedback";

const UPSTREAM_HOST = "https://cloud.umami.is";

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

  let upstreamPath: string | null = null;
  if (path === "script.js" && request.method === "GET") {
    upstreamPath = "/script.js";
  } else if (path === "send" && request.method === "POST") {
    upstreamPath = "/api/send";
  }

  if (!upstreamPath) {
    return new Response("Not Found", { status: 404 });
  }

  const upstreamUrl = `${UPSTREAM_HOST}${upstreamPath}`;
  const headers = new Headers();
  const ua = request.headers.get("user-agent");
  if (ua) headers.set("user-agent", ua);
  const lang = request.headers.get("accept-language");
  if (lang) headers.set("accept-language", lang);
  const ct = request.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-forwarded-for", ip);

  const upstreamRequest = new Request(upstreamUrl, {
    method: request.method,
    headers,
    body: request.method === "POST" ? await request.text() : undefined,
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
