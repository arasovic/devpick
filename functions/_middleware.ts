import { applySecurityHeaders } from "./lib/security-headers";

interface MiddlewareContext {
  request: Request;
  next: () => Promise<Response>;
}

export const onRequest = async (context: MiddlewareContext): Promise<Response> => {
  const response = await context.next();
  return applySecurityHeaders(context.request, response);
};
