import assert from "node:assert/strict";
import {
  COMPOSITE_CANARY_CAP,
  COMPOSITE_CANARY_FIXTURE_IDS,
  COMPOSITE_CANARY_ROLE_LIMITS,
  buildCompositeCanaryPolicies,
  parseCompositeCanaryOptions,
  planCompositeCanary,
} from "../lib/facts-first-composite-canary";

const policies = buildCompositeCanaryPolicies();
assert.deepEqual(
  policies.map(({ role, model, reasoningEffort }) => ({ role, model, reasoningEffort })),
  [
    { role: "content_writer", model: "openai/gpt-5.4-mini", reasoningEffort: "low" },
    {
      role: "content_auditor",
      model: "google/gemini-2.5-flash-lite",
      reasoningEffort: null,
    },
  ]
);

assert.deepEqual(COMPOSITE_CANARY_FIXTURE_IDS, ["got-vs-superagent", "summary-got"]);
assert.deepEqual(COMPOSITE_CANARY_ROLE_LIMITS, {
  content_writer: { maxInputBytes: 20_000, maxOutputTokens: 3_000 },
  content_auditor: { maxInputBytes: 60_000, maxOutputTokens: 6_000 },
});

const plan = planCompositeCanary(COMPOSITE_CANARY_CAP);
assert.equal(plan.worstCaseCalls, 8);
assert.equal(plan.worstCaseCost, 0.1476);
assert.equal(plan.approvedCap, 0.15);
assert.deepEqual(plan.fixtureIds, ["got-vs-superagent", "summary-got"]);

assert.throws(
  () => planCompositeCanary(0.14),
  /worst-case cost \$0\.1476 exceeds the approved cap \$0\.1400/u
);
assert.throws(() => planCompositeCanary(0.16), /must not exceed \$0\.15/u);

assert.deepEqual(parseCompositeCanaryOptions([]), { yes: false, maxCost: 0.15 });
assert.deepEqual(parseCompositeCanaryOptions(["--", "--yes", "--max-cost=0.15"]), {
  yes: true,
  maxCost: 0.15,
});
assert.throws(() => parseCompositeCanaryOptions(["--yes"]), /--yes requires --max-cost/u);
assert.throws(() => parseCompositeCanaryOptions(["--unknown"]), /Unknown argument/u);
