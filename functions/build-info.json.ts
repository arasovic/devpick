interface RouteContext {
  request: Request;
  params: Record<string, string | string[]>;
  env: Record<string, unknown>;
}

export const onRequest = async (_context: RouteContext): Promise<Response> =>
  new Response("Not Found", {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex",
    },
  });
