type AnalyticsDropReason = "bot-user-agent" | "sparse-pageview-headers";

interface AnalyticsForwardingDecision {
  forward: boolean;
  reason?: AnalyticsDropReason;
}

const BOT_USER_AGENT_PATTERN =
  /(bot|crawler|spider|scraper|crawling|headlesschrome|phantomjs|puppeteer|playwright|selenium|curl|wget|python-requests|go-http-client|httpclient)/i;

export function getAnalyticsForwardingDecision(
  request: Request,
  body: string
): AnalyticsForwardingDecision {
  const userAgent = request.headers.get("user-agent") ?? "";
  if (BOT_USER_AGENT_PATTERN.test(userAgent)) {
    return { forward: false, reason: "bot-user-agent" };
  }

  if (!hasEventName(body) && hasSparseBrowserHeaders(request)) {
    return { forward: false, reason: "sparse-pageview-headers" };
  }

  return { forward: true };
}

function hasSparseBrowserHeaders(request: Request): boolean {
  return (
    !request.headers.get("accept-language") &&
    !request.headers.get("sec-fetch-site") &&
    !request.headers.get("sec-ch-ua")
  );
}

function hasEventName(body: string): boolean {
  try {
    return typeof (JSON.parse(body) as { payload?: { name?: unknown } }).payload?.name === "string";
  } catch {
    return false;
  }
}
