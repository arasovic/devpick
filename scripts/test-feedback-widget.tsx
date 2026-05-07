import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import FeedbackWidget, { feedbackStatusMessages } from "../src/components/FeedbackWidget";

const html = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="react-vs-vue"
    pageType="comparison"
    pageUrl="https://devpick.co/react-vs-vue"
    defaultType="inaccuracy"
    initialOpen
  />
);
const categoryHtml = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="frontend-framework"
    pageType="category"
    pageUrl="https://devpick.co/best/frontend-framework"
    defaultType="suggestion"
  />
);
const generalHtml = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="about"
    pageType="general"
    pageUrl="https://devpick.co/about"
    defaultType="suggestion"
  />
);

assert.match(html, /Spot an issue\?/);
assert.match(html, /Send a short anonymous correction for this page\./);
assert.match(html, /Flag page/);
assert.match(categoryHtml, /Missing a library or seeing stale data\?/);
assert.match(categoryHtml, /Suggest a correction\./);
assert.match(generalHtml, /Have a note for devpick\?/);
assert.match(generalHtml, /Send anonymous feedback\./);
assert.match(html, /name="feedback_type"/);
assert.match(html, /Wrong data/);
assert.match(html, /Bug/);
assert.match(html, /Suggestion/);
assert.match(html, /Package request/);
assert.match(html, /Other/);
assert.match(html, /name="message"/);
assert.match(html, /minLength="10"/);
assert.match(html, /maxLength="2000"/);
assert.match(html, /What should we fix\?/);
assert.match(html, /Send correction/);
assert.match(html, /name="company"/);
assert.match(html, /Anonymous\. Do not include personal information\./);
assert.equal(feedbackStatusMessages.success, "Correction received.");
assert.equal(feedbackStatusMessages.rate_limited, "Too many submissions. Try again later.");
assert.equal(feedbackStatusMessages.error, "Correction could not be sent.");
assert.equal(html.includes('name="email"'), false);
assert.equal(html.includes('type="email"'), false);
assert.equal(html.includes('name="name"'), false);

console.log("feedback widget tests passed");
