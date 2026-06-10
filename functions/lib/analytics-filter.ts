export type AnalyticsDropReason = "bot-user-agent" | "sparse-pageview-headers";

export interface AnalyticsForwardingDecision {
  forward: boolean;
  reason?: AnalyticsDropReason;
}

const BOT_USER_AGENT_PATTERN =
  /(bot|crawler|spider|scraper|crawling|headlesschrome|phantomjs|puppeteer|playwright|selenium|curl|wget|python-requests|go-http-client|httpclient)/i;

const QUALITY_EVENTS = new Set([
  "engaged_session",
  "content_scroll",
  "search",
  "search_zero",
  "outbound",
  "support_click",
  "catcher_start",
  "catcher_over",
  "not_found",
  "theme_toggle",
]);

export function getAnalyticsForwardingDecision(
  request: Request,
  body: string
): AnalyticsForwardingDecision {
  const userAgent = request.headers.get("user-agent") ?? "";
  if (BOT_USER_AGENT_PATTERN.test(userAgent)) {
    return { forward: false, reason: "bot-user-agent" };
  }

  if (isPageviewLike(body) && hasSparseBrowserHeaders(request)) {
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

function isPageviewLike(body: string): boolean {
  const eventName = readEventName(body);
  return eventName === null || eventName === "$pageview" || eventName === "pageview";
}

function readEventName(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as {
      type?: unknown;
      payload?: {
        name?: unknown;
      };
      event_name?: unknown;
    };
    const name = parsed.payload?.name ?? parsed.event_name;
    if (typeof name === "string") return name;
    if (typeof parsed.type === "string" && QUALITY_EVENTS.has(parsed.type)) return parsed.type;
  } catch {
    return null;
  }

  return null;
}
