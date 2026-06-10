import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chart = readFileSync("src/components/DownloadChart.tsx", "utf8");
const queries = readFileSync("src/lib/queries.ts", "utf8");

assert.match(chart, /useMediaQuery\("\(max-width: 640px\)"\)/);
assert.match(chart, /width: compact \? 360 : 800/);
assert.match(chart, /height: compact \? 280 : 300/);
assert.match(chart, /maxXLabels: compact \? 3 : 6/);
assert.match(chart, /tickFractions: compact \? \[0, 0\.5, 1\] : \[0, 0\.25, 0\.5, 0\.75, 1\]/);
assert.match(chart, /aspect-\[9\/7\] sm:aspect-\[8\/3\]/);
assert.match(chart, /useId/);
assert.match(chart, /aria-labelledby/);
assert.match(chart, /aria-roledescription="line chart"/);
assert.match(chart, /tabIndex=\{0\}/);
assert.match(chart, /onKeyDown/);
assert.match(chart, /role="status"/);
assert.match(chart, /bg-lab text-ink dark:bg-coal dark:text-bone/);
assert.match(chart, /border-rule-strong dark:border-bone/);
assert.doesNotMatch(chart, /bg-coal text-bone dark:border-bone dark:bg-bone dark:text-ink/);
assert.match(queries, /date_trunc\('month', current_date\)::date - interval '12 months'/);
assert.match(queries, /date_trunc\('month', current_date\)::date/);
