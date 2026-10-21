# Classification Model Bake-off (2026-10-21)

## Result

Decision: classify weekly discovery candidates with `openai/gpt-6-luna` at reasoning effort `none`, and remove the gemini fallback.

- `openai/gpt-6-luna` passed 30/30: 20/20 fitting categories and 10/10 wrong categories. It had 0 JSON failures and 0 `finish=length` truncations.
- `google/gemini-2.5-flash-lite` answered 15/15 correctly. The other 15 requests got 429 from OpenRouter's shared Google AI Studio pool, the same limit that moved generation to luna.
- The acceptance rule was set before the run: luna's accuracy must be at least gemini's, with 0 JSON failures and 0 truncations at the 50-token cap. Luna meets it.

## Method

- Command: `pnpm test -- --name ai-bakeoff --manual -- --yes --mode=classification --models=google/gemini-2.5-flash-lite,openai/gpt-6-luna --max-cost=0.05` on Node 22.
- The task uses the production prompt (`buildCategoryClassificationPrompt`), the 50-token output cap and `categoryClassificationSchema`. Each prompt names one category, as production names only the candidate's source categories.
- Fixed sample: 20 packages with their own category and 10 packages with a wrong category. The harness checks each label against the database before any model call.
- A fitting sample passes when the model returns that category with medium or high confidence. A wrong-category sample passes when the model returns `none` or low confidence. Every pass also needs `finish=stop`.
- Luna ran at reasoning effort `none`. Gemini ran without a reasoning parameter, as in the old discovery path.
- One sample per task, no retries. The run reads the database and writes nothing.

## Results

| Model                          | Pass  | Fitting | Wrong | JSON fail | Truncated | Est. cost | Avg time |
| ------------------------------ | ----- | ------- | ----- | --------: | --------: | --------: | -------: |
| `google/gemini-2.5-flash-lite` | 15/30 | 11/20   | 4/10  |         0 |         0 |   $0.0004 |    0.4 s |
| `openai/gpt-6-luna`            | 30/30 | 20/20   | 10/10 |         0 |         0 |   $0.0019 |    1.5 s |

- All 15 gemini failures are 429s with `limit_source: upstream_provider_shared_pool` and `is_byok: false`. Every gemini answer that arrived was correct.
- Luna answered with `high` confidence on all 30 samples, including `none` on the 10 wrong categories. It used 16–25 output tokens against the 50-token cap.
- Total estimated spend: $0.0023 of the $0.05 cap. Luna's cost uses its highest endpoint price, so it is an upper bound.

## Discovery smoke

`discover-packages.ts --dry-run --category validation --max 5 --detail-budget 10` ran the production path with luna. It classified 2/2 candidates with no AI errors, at $0.0001. Dry-run classifies but does not write to the database.

Both candidates are `@univerjs/sheets-data-validation` plugins: spreadsheet add-ons, not validation libraries. Luna accepted this near miss with high confidence. The fixed sample's wrong categories are clear mismatches, so the bake-off does not measure near misses, and gemini was not run on these two. Weekly evaluation with `openai/gpt-6-sol` stays the gate that rejects such candidates.

## Why the old path was a risk

Before this change, a classification error only reached `console.info`. A week where every call got 429 looked like a normal week with 0 candidates. Discovery now emits a warning annotation and a Step Summary row for AI errors, and fails the run when every classification fails.
