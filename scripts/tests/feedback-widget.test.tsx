import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import FeedbackWidget, { feedbackStatusMessages } from "../../src/components/FeedbackWidget";

const comparisonClosedHtml = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="react-vs-vue"
    pageType="comparison"
    pageUrl="https://dp.arasmehmet.com/react-vs-vue"
    defaultType="inaccuracy"
  />
);
const comparisonOpenHtml = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="react-vs-vue"
    pageType="comparison"
    pageUrl="https://dp.arasmehmet.com/react-vs-vue"
    defaultType="inaccuracy"
    initialOpen
  />
);
const categoryHtml = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="frontend-framework"
    pageType="category"
    pageUrl="https://dp.arasmehmet.com/best/frontend-framework"
    defaultType="suggestion"
  />
);
const generalHtml = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="about"
    pageType="general"
    pageUrl="https://dp.arasmehmet.com/about"
    defaultType="suggestion"
  />
);
const h3Html = renderToStaticMarkup(
  <FeedbackWidget
    pageSlug="react-vs-vue"
    pageType="comparison"
    pageUrl="https://dp.arasmehmet.com/react-vs-vue"
    defaultType="inaccuracy"
    headingLevel="h3"
  />
);

assert.match(comparisonClosedHtml, /CORRECTIONS/);
assert.match(comparisonClosedHtml, /Spot wrong data on this page\?/);
assert.match(comparisonClosedHtml, /Spot wrong data here\?/);
assert.match(
  comparisonClosedHtml,
  /A short note helps us fix it\. We read every one; confirmed fixes ship in the next nightly build\./
);
assert.match(comparisonClosedHtml, /Add a correction/);
assert.match(comparisonClosedHtml, /ANONYMOUS/);
assert.match(comparisonClosedHtml, /No email\. No account\. No tracking after submit\./);
assert.match(comparisonClosedHtml, /HOW WE RESPOND/);
assert.match(
  comparisonClosedHtml,
  /Confirmed fixes ship in the next nightly build\. We don(?:'|&#x27;)t email back\./
);
assert.match(comparisonClosedHtml, /PRIVACY/);
assert.match(comparisonClosedHtml, /Do not include personal info\./);
assert.match(comparisonClosedHtml, /Anonymous · No account · No email back/);
assert.match(comparisonClosedHtml, /md:grid-cols-\[1fr_280px\]/);
assert.match(comparisonClosedHtml, /<h2/);

assert.match(comparisonOpenHtml, /TYPE/);
assert.match(comparisonOpenHtml, /Wrong data/);
assert.match(comparisonOpenHtml, /Bug/);
assert.match(comparisonOpenHtml, /Suggestion/);
assert.match(comparisonOpenHtml, /Pkg request/);
assert.match(comparisonOpenHtml, /Other/);
assert.match(comparisonOpenHtml, /name="feedback_type"/);
assert.match(comparisonOpenHtml, /name="message"/);
assert.match(comparisonOpenHtml, /minLength="10"/);
assert.match(comparisonOpenHtml, /maxLength="2000"/);
assert.match(comparisonOpenHtml, /What should we fix\?/);
assert.match(comparisonOpenHtml, /Send correction/);
assert.match(comparisonOpenHtml, /name="company"/);
assert.match(comparisonOpenHtml, /Anonymous · No account · No email back · No personal info/);

assert.match(categoryHtml, /Missing a package or seeing stale data\?/);
assert.match(categoryHtml, /Missing a package\?/);
assert.match(
  categoryHtml,
  /Tell us which package or which figure\. Confirmed fixes ship in the next nightly build\./
);

assert.match(generalHtml, /Have a note for devpick\?/);
assert.match(generalHtml, /Have a note\?/);
assert.match(generalHtml, /Anonymous\. No email back\. We read every one\./);

assert.match(h3Html, /<h3/);
assert.equal(/<h2/.test(h3Html), false);

assert.equal(feedbackStatusMessages.success, "Correction received.");
assert.equal(feedbackStatusMessages.rate_limited, "Too many submissions. Try again later.");
assert.equal(feedbackStatusMessages.error, "Correction could not be sent.");

assert.equal(comparisonClosedHtml.includes('name="email"'), false);
assert.equal(comparisonClosedHtml.includes('type="email"'), false);
assert.equal(comparisonClosedHtml.includes('name="name"'), false);
assert.equal(comparisonClosedHtml.includes("Flag page"), false);
assert.equal(comparisonClosedHtml.includes("Spot an issue"), false);
assert.equal(comparisonClosedHtml.includes("EDITORIAL"), false);
