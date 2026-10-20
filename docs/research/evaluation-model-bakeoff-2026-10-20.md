# Evaluation Model Bake-off (2026-10-20)

## Result

Recommendation: replace `openai/gpt-4.1` with `openai/gpt-6-sol` at reasoning effort `none`.

- In all 3 samples it rejected both packages that humans rejected after a gpt-4.1 approval (pixelmatch, flat-cache). gpt-4.1 approved pixelmatch in all 4 live samples.
- It had no schema, name or `length` failure in 12 chunks. gpt-4.1 broke name fidelity in 1 of 16 live chunks, which fails a production weekly run closed.
- Weakness: it is borderline on @carbon/icons-react, which humans promoted. It scored 72, 67 and 65, so it approved carbon in only 1 of 3 samples and never selected it.
- It is not a drop-in swap. At its default reasoning effort it truncated (`finish_reason=length`) under the production output budget. The switch needed the code changes in [Switch prerequisites](#switch-prerequisites).

Outcome: evaluation now uses `openai/gpt-6-sol` at reasoning effort `none`.

## Why a replacement

OpenRouter announced that GPT-4o and GPT-4.1 retire on 2027-01-14. On 2026-10-20 the catalog still showed `expiration_date: null` for `openai/gpt-4.1`. Weekly discovery uses only `models.evaluate` in `data/ai-overrides.json`, with no model fallback, so the retirement stops candidate evaluation.

## Method

- Harness: `pnpm test -- --name ai-evaluate-bakeoff --manual -- --yes --max-cost=<cap>`. It uses the production prompt builder, the 20-candidate chunking, the `n × 100 + 200` output budget, `response_format: json_object`, the production response schema and the production selector (`MIN_SCORE` 70, `MAX_AUTO_APPROVE` 3). It makes no database writes and changes no candidate status.
- Fixture: `scripts/tests/fixtures/evaluation-bakeoff-w43.json`, two W43 batches and 55 candidates in total.
  - `w43-pr25`: 41 candidates from one weekly run, chunked 20/20/1 as in production. pixelmatch is alone in the third chunk.
  - `w43-pr22`: 14 candidates from another weekly run. This batch adds flat-cache.
  - Category membership comes from `data/seed-packages.json` at the commit before each run. It matches the category counts in the run logs.
  - Weekly downloads come from the npm downloads API for 2026-10-12..2026-10-18. Stars come from devpick. Candidates keep the logged category order and are sorted by name inside each category. The database was not read.
- Human outcomes: humans promoted @logtape/logtape, @carbon/icons-react, highcharts and cache-manager. They rejected pixelmatch and flat-cache in review PRs after historical gpt-4.1 approved both. The 4 deferred candidates have no label.
- Request: identical to production. Variants with `@effort` add `reasoning: { effort }`, which production did not send at the time of the bake-off.
- Runs: `2026-10-20T11-44-06-011Z` (run 1, default reasoning), `2026-10-20T11-51-22-166Z` (run 2, explicit effort) and `2026-10-20T12-01-55-688Z` (run 3, confirmation: gpt-4.1 and gpt-6-sol@none, two repeats).

## Results

"Human" counts outcomes where a score of 70 or more matches a human approve, or a score under 70 matches a human reject. "Same-run gpt-4.1" and "Historical gpt-4.1" count matching approve/reject verdicts.

| Model (run)                  | Valid chunks | `length` | Unknown / dup / missing names | Human   | pixelmatch / flat-cache | Same-run gpt-4.1 | Historical gpt-4.1 | Scores <60 / 60-69 / 70-79 / ≥80 | Output tokens (reasoning) |    Cost |
| ---------------------------- | -----------: | -------: | ----------------------------- | ------- | ----------------------- | ---------------: | -----------------: | -------------------------------- | ------------------------: | ------: |
| gpt-4.1 (1)                  |          4/4 |        0 | 0 / 0 / 0                     | 5/6     | 92 / 53                 |              n/a |              47/55 | 37 / 8 / 3 / 7                   |                  3658 (0) | $0.0444 |
| gpt-6-luna, default (1)      |          2/4 |        2 | 1 / 0 / 14                    | 3/6     | 86 / 57                 |            14/15 |              14/15 | 12 / 0 / 0 / 3                   |               6115 (3378) | $0.0040 |
| gpt-5.6-luna, default (1)    |          1/4 |        3 | 1 / 0 / 25                    | 0/6     | 88 / -                  |              1/1 |                1/1 | 0 / 0 / 0 / 1                    |               6232 (4095) | $0.0093 |
| gpt-6-sol, default (1)       |          3/4 |        1 | 0 / 0 / 0                     | 5/6     | - / 56                  |            47/54 |              47/54 | 44 / 2 / 3 / 5                   |               5726 (2285) | $0.0758 |
| gpt-4.1 (2)                  |          4/4 |        0 | 0 / 0 / 0                     | 5/6     | 93 / 46                 |              n/a |              45/55 | 31 / 14 / 3 / 7                  |                  3757 (0) | $0.0385 |
| gpt-6-luna@none (2)          |          4/4 |        0 | 0 / 0 / 0                     | 5/6     | 62 / 53                 |            46/55 |              50/55 | 44 / 6 / 4 / 1                   |                  4002 (0) | $0.0029 |
| gpt-6-luna@low (2)           |          4/4 |        0 | 0 / 0 / 0                     | 4/6     | 85 / 49                 |            45/55 |              49/55 | 43 / 2 / 5 / 5                   |                4834 (877) | $0.0033 |
| gpt-5.6-luna@none (2)        |          4/4 |        0 | 0 / 0 / 0                     | 5/6     | 88 / 57                 |            49/55 |              49/55 | 39 / 6 / 5 / 5                   |                  3823 (0) | $0.0064 |
| gpt-5.6-luna@low (2)         |          4/4 |        0 | 0 / 0 / 0                     | 4/6     | 92 / 78                 |            45/55 |              47/55 | 38 / 3 / 7 / 7                   |               5036 (1108) | $0.0079 |
| **gpt-6-sol@none (2)**       |          4/4 |        0 | 0 / 0 / 0                     | **6/6** | 62 / 58                 |            46/55 |              48/55 | 43 / 5 / 3 / 4                   |                  3476 (0) | $0.0533 |
| gpt-6-sol@low (2)            |          4/4 |        0 | 0 / 0 / 0                     | **6/6** | 62 / 64                 |            45/55 |              49/55 | 42 / 5 / 4 / 4                   |                3850 (518) | $0.0570 |
| gpt-4.1 (3, repeat 1)        |          4/4 |        0 | 0 / 0 / 0                     | 5/6     | 86 / 50                 |              n/a |              47/55 | 36 / 9 / 4 / 6                   |                  3600 (0) | $0.0345 |
| gpt-4.1 (3, repeat 2)        |          3/4 |        0 | 1 / 0 / 0                     | 4/6     | 92 / 55                 |              n/a |              30/35 | 24 / 4 / 1 / 6                   |                  3796 (0) | $0.0361 |
| gpt-6-sol@none (3, repeat 1) |          4/4 |        0 | 0 / 0 / 0                     | 5/6     | 64 / 61                 |            45/55 |              47/55 | 41 / 6 / 4 / 4                   |                  3270 (0) | $0.0357 |
| gpt-6-sol@none (3, repeat 2) |          4/4 |        0 | 0 / 0 / 0                     | 5/6     | 62 / 56                 |            46/55 |              48/55 | 43 / 5 / 3 / 4                   |                  3617 (0) | $0.0392 |

Cost is per full pass of 55 candidates. Run 1 costs are corrected here: the account uses BYOK, so OpenRouter reported `usage.cost: 0` and the real charge was in `cost_details.upstream_inference_cost`. A harness fix landed before run 2. In run 3, "Same-run gpt-4.1" compares with gpt-4.1 repeat 1. The failed gpt-4.1 chunk in run 3 repeat 2 is left out of its agreement counts. Total spend for all three runs: $0.4484.

Human misses: gpt-4.1 and gpt-5.6-luna@none approve pixelmatch. gpt-6-sol@none in run 3 rejects @carbon/icons-react (67, 65). gpt-4.1 in run 3 repeat 2 also loses @logtape/logtape to its failed chunk. gpt-6-luna@none rejects @carbon/icons-react (60). gpt-6-luna@low approves pixelmatch and rejects cache-manager (59). gpt-5.6-luna@low approves pixelmatch and flat-cache (78).

## Findings

1. Default reasoning breaks the production budget. All three new models reason at medium effort by default, and reasoning tokens count against `max_tokens`. gpt-6-luna and gpt-5.6-luna truncated on the 20-candidate chunks. gpt-6-sol truncated on the 1-candidate chunk (209 reasoning tokens in a 300-token budget). The two unknown names in run 1 (`rc`, `<invalid>`) are cut-off names from truncated JSON, not hallucinated packages.
2. An explicit effort fixes truncation. Every `@none` and `@low` variant returned 4/4 valid chunks with no name errors.
3. gpt-4.1 drifts from its own history. Its two live runs agree on 51/55 verdicts, and only 45 to 47 of 55 match its historical decisions. Both live runs would approve serverless (92) and pg (91 to 92), which it did not approve in W43.
4. gpt-6-sol judges category fit. It rejects pixelmatch because image diffing is not compared with the image-processing packages. This is the reason a human gave in a review PR. It rejects serverless because Serverless Framework is a deployment platform, not a CLI-building library. It picks `@mikro-orm/core` (82 to 90) as the primary MikroORM package and rejects the unscoped `mikro-orm` as redundant. gpt-4.1 calls `@mikro-orm/core` an internal package.
5. gpt-6-sol rejects pg (6 to 21) because a PostgreSQL driver is a different layer from the ORMs in the category. This has no human label. It is a policy choice to confirm, not a measured error.
6. gpt-6-sol@none and @low agree on 51/55 verdicts. Both have zero schema, name and length failures.
7. Both models flip borderline candidates between runs. gpt-4.1 agrees with itself on 51/55 verdicts (33/35 with the failed chunk left out). gpt-6-sol@none agrees with itself on 51 to 53 of 55. gpt-4.1 always selects serverless and pixelmatch. gpt-6-sol@none always selects cache-manager, highcharts, @mikro-orm/core and @logtape/logtape. In one sample it also approved and selected dataloader (72; 63 and 61 in the other two).
8. gpt-4.1 broke name fidelity in run 3 repeat 2. It returned a decision for `minisearch`, an existing search package from the category context, so the schema rejected the chunk. A production weekly run failed closed on the same failure class (`rc-notification`).

## Why gpt-6-sol@none

- It rejects pixelmatch (62 to 64) and flat-cache (56 to 61) in all 3 samples, with category-fit reasons that match the human reviews. gpt-4.1 approves pixelmatch in all 4 live samples (86 to 93).
- It had no schema, name or `length` failure in 12 chunks. gpt-4.1 failed 1 of 16 live chunks on name fidelity.
- `none` produces no reasoning tokens, so the existing `n × 100 + 200` budget keeps its margin. `@low` used 196 of 300 tokens on the 1-candidate chunk.
- Cost is $0.036 to $0.053 per 55 candidates against $0.035 to $0.044 for gpt-4.1. Weekly spend stays at a few cents.

Tradeoff: a gpt-4.1 false positive (pixelmatch) reaches the review PR, where a human rejects it. A gpt-6-sol false negative (carbon) never reaches review. If carbon-like packages matter, check rejected scores between 60 and 69 in the weekly Step Summary during the first weeks after the switch.

Cheaper alternative: gpt-5.6-luna@none is 6× cheaper than gpt-4.1 and matches 5/6 labels. It repeats the gpt-4.1 mistake on pixelmatch (88), so it does not improve evaluation quality.

## Switch prerequisites

At the time of the bake-off, the switch needed these changes. The first three are now in place.

- `scripts/lib/openai.ts`: `callModel` had to send `reasoning: { effort }` when the resolved model sets it. At the time of the bake-off, production did not send reasoning.
- `scripts/lib/ai-overrides.ts` and `data/ai-overrides.json`: the `evaluate` entry needed a reasoning effort field.
- `MODEL_PRICING` in `scripts/lib/openai.ts`: `openai/gpt-6-sol` ($2.00 / $10.00 per million tokens) was missing. `openai/gpt-5.6-luna` was listed at $0.10 / $0.60 but cost $0.20 / $1.20, and `openai/gpt-6-luna` ($0.10 / $0.50) was missing. `scripts/tests/ai-model-bakeoff.test.ts` had the same stale gpt-5.6-luna price.
- If evaluation is later moved behind the catalog preflight in `scripts/lib/openrouter-catalog.ts`, its reasoning effort enum (`low`, `medium`, `high`) must also accept `none`.
- `openai/gpt-6.1-sol` was also in the catalog. It was not tested.

## Confirmation run

Run 3 repeated gpt-4.1 and gpt-6-sol@none twice. The pre-set acceptance check was: pixelmatch and flat-cache under 70, the four promoted packages approved, and no `length` finish. gpt-6-sol@none met it except for @carbon/icons-react, which it scored 67 and 65.
