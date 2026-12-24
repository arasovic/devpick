# Source Rule and Reasoning Effort Bake-off (2026-12-24)

## Result

Decision: generation stays on `openai/gpt-6-luna` at reasoning effort `none`, with source rule B: a text builds on the README and may add widely known, version-independent facts.

- Rule A (README and package data only) gave 10 faulty texts out of 34. Rule B gave 8.
- Effort `medium` gave 13 faulty texts out of 34, effort `none` gave 11 in the same blind review. Two more `medium` texts are arguable; counting them gives 15.
- The limit fixed before the effort run: fewer faulty texts win, a tie keeps thinking off, no further run. The owner later allowed one more run for a different question, see [Single features as reasons](#single-features-as-reasons).
- The gap is small. The same saved texts of rule B got 8 in the first review and 11 in the second, so two reviews differ by more than the two efforts do. The data shows no gain from `medium`. It does not prove that `medium` is worse.

## Method

- 38 fixed samples: 24 comparisons, 10 packages, 4 categories. The 34 comparisons and packages count.
- A text is faulty when a primary source shows a claim to be false, or when it misleads a choice: it denies a feature that exists, credits a feature of another package, sells a shared feature as a difference, or recommends a deprecated package without saying so.
- Two reviewers judged both versions blind, with the order of the versions changed per sample. A finding needs a quote and a primary source.
- For the effort comparison, every finding that hit only one version was checked again before the key was opened.
- All 38 prompts of the `medium` run are identical to the prompts of rule B. The texts of rule B were not generated again.
- `medium` ran with 16,000 extra output tokens, because thinking tokens count towards `max_tokens`.

## Runs

| Run         | First try | Final | Mean verdict | Billed cost | Completion tokens |
| ----------- | --------: | ----: | -----------: | ----------: | ----------------: |
| A, `none`   |     14/38 | 28/38 |    201 words |      $0.026 |            27,246 |
| B, `none`   |     28/38 | 36/38 |    193 words |      $0.020 |            20,047 |
| B, `medium` |     35/38 | 36/38 |    175 words |      $0.032 |            44,539 |

- The passes are those of the content check at the time of each run. The check now also rejects phrases such as "supplied example" and "provided API description". With it, the saved final texts of A pass 26/38 and those of B 32/38.
- The costs of A and B are computed from the tokens and the live price. The cost of `medium` is what OpenRouter billed.
- `medium` used 689 thinking tokens per call on average, 2,187 at most. Every call ended with `finish=stop`, the slowest after 13.3 s.

## Faulty texts of the effort comparison

- Both efforts: `@rslint/core`, `bun-vs-deno`, `cac-vs-commander`, `chart.js-vs-echarts`, `eslint-vs-rslint-core`, `got-vs-superagent`, `i18next-vs-next-intl`, `jotai-vs-zustand`, `jspdf-vs-pdfkit`, `rollup-vs-vite`.
- Only `none`: `ava-vs-cypress`.
- Only `medium`: `ajv-vs-zod`, `lexical-vs-tiptap-core`, `socket.io-vs-ws`. Arguable: `drizzle-orm-vs-prisma`, `multer-vs-uploadthing`.

Almost every fault has one form: the README of one package names a feature, the other README does not, and the text sells it as a difference. The shared features are now `context` notes for those pairs in `data/ai-overrides.json`. Their effect is not measured.

## Single features as reasons

This run came after the decision above that there is no further run. The owner changed that decision once, because most faulty comparisons sold a feature of both packages as a reason to pick one.

Decision: a tie, so the rule of the prompt stays. The tested rule gave no gain.

- Tested rule: a reason or a criterion comes only from what a package is for, its target runtime or framework, its programming model or API style, or the hosted service it needs. A single feature counts only when the prompt describes it for both packages. It replaced the line "Before you call something a difference ...".
- Run: the 24 comparisons once, `openai/gpt-6-luna`, effort `none`. All 24 prompts differ from the saved prompts of rule B only in that line, and the later notes were left out. Billed: $0.0195 of a $0.05 cap. First try 12/24, final 21/24, against 17/24 and 22/24 for rule B. The new texts went through the stricter content check, those of rule B through the earlier one.

| Faulty comparisons out of 24 | Rule B | Tested rule |
| ---------------------------- | -----: | ----------: |
| Certain                      |     10 |           9 |
| With arguable ones           |     12 |          12 |

- Faulty in both: `ava-vs-cypress`, `bun-vs-deno`, `cac-vs-commander`, `chart.js-vs-echarts`, `got-vs-superagent`, `i18next-vs-next-intl`, `jotai-vs-zustand`, `jspdf-vs-pdfkit`, `rollup-vs-vite`.
- `eslint-vs-rslint-core` is faulty with rule B and arguable with the tested rule.
- Arguable only with rule B: `lemonsqueezy-lemonsqueezy.js-vs-stripe`, `socket.io-vs-ws`. Arguable only with the tested rule: `dayjs-vs-luxon`, `lexical-vs-tiptap-core`.

Limits:

- One reviewer read the texts.
- In 9 pairs the reviewer recognized the version before the key was opened.
- The rule "a tie when the certain count and the total count do not point the same way" was set after the texts were read and before the key was opened.
