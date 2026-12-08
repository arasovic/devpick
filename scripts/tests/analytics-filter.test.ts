import assert from "node:assert/strict";
import { getAnalyticsForwardingDecision } from "../../functions/lib/analytics-filter";

const pageviewBody = JSON.stringify({
  type: "event",
  payload: {
    name: "$pageview",
    url: "https://dp.arasmehmet.com/react-vs-vue",
  },
});

const engagedBody = JSON.stringify({
  type: "event",
  payload: {
    name: "engaged_session",
    url: "https://dp.arasmehmet.com/react-vs-vue",
  },
});

const supportClickBody = JSON.stringify({
  type: "support_click",
  payload: {
    url: "https://dp.arasmehmet.com/about",
  },
});

function request(headers: Record<string, string>) {
  return new Request("https://dp.arasmehmet.com/api/send", {
    method: "POST",
    headers,
    body: pageviewBody,
  });
}

assert.equal(
  getAnalyticsForwardingDecision(
    request({
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125 Safari/537.36",
      "accept-language": "en-US,en;q=0.9",
      "sec-fetch-site": "same-origin",
      "sec-ch-ua": '"Chromium";v="125", "Google Chrome";v="125"',
    }),
    pageviewBody
  ).forward,
  true
);

assert.deepEqual(
  getAnalyticsForwardingDecision(
    request({
      "user-agent": "Mozilla/5.0 AppleWebKit/537.36 Chrome/125 Safari/537.36 Googlebot/2.1",
      "accept-language": "en-US,en;q=0.9",
    }),
    pageviewBody
  ),
  { forward: false, reason: "bot-user-agent" }
);

assert.deepEqual(
  getAnalyticsForwardingDecision(
    request({
      "user-agent":
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/125 Safari/537.36",
      "accept-language": "en-US,en;q=0.9",
    }),
    pageviewBody
  ),
  { forward: false, reason: "bot-user-agent" }
);

assert.deepEqual(
  getAnalyticsForwardingDecision(
    request({
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125 Safari/537.36",
    }),
    pageviewBody
  ),
  { forward: false, reason: "sparse-pageview-headers" }
);

assert.equal(
  getAnalyticsForwardingDecision(
    request({
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125 Safari/537.36",
    }),
    engagedBody
  ).forward,
  true
);

assert.equal(
  getAnalyticsForwardingDecision(
    request({
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125 Safari/537.36",
    }),
    supportClickBody
  ).forward,
  true
);
