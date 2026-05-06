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

assert.match(html, /Report an issue/);
assert.match(html, /name="feedback_type"/);
assert.match(html, /Inaccuracy/);
assert.match(html, /Bug/);
assert.match(html, /Suggestion/);
assert.match(html, /Package request/);
assert.match(html, /Other/);
assert.match(html, /name="message"/);
assert.match(html, /minLength="10"/);
assert.match(html, /maxLength="2000"/);
assert.match(html, /name="company"/);
assert.match(html, /Do not include personal information\. Feedback is stored anonymously\./);
assert.equal(feedbackStatusMessages.success, "Feedback saved.");
assert.equal(feedbackStatusMessages.rate_limited, "Too many submissions. Try again later.");
assert.equal(feedbackStatusMessages.error, "Feedback could not be saved.");
assert.equal(html.includes('name="email"'), false);
assert.equal(html.includes('type="email"'), false);
assert.equal(html.includes('name="name"'), false);

console.log("feedback widget tests passed");
