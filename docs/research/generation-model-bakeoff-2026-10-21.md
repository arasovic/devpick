# Generation Model Bake-off (2026-10-21)

## Result

Decision: nightly generation moved to `openai/gpt-6-luna` at reasoning effort `none`, chosen over BYOK. The bake-off alone favored gemini; see [Outcome](#outcome).

- `openai/gpt-6-luna` and `deepseek/deepseek-v4.1-flash` passed 8/8. The model in use at the time (gemini) passed 7/8. `anthropic/claude-haiku-5.5` passed 5/8.
- The one gemini failure is a first-shot shape failure on `winston`. It did not repeat: 4 of 4 later samples passed. The nightly also gives shape failures one correction retry.
- Haiku fails the comparisons because its verdicts are too short: 440–476 words against the 550-word minimum, in all 3 comparisons.
- The 429s come from OpenRouter's shared Google AI Studio pool (`limit_source: upstream_provider_shared_pool`, `is_byok: false`), not from devpick's own quota. See [429 source](#429-source).
- At the time, gpt-6-luna was the first candidate if the 429s got worse. Its estimated cost was up to 2.3x gemini's, and it was about 5x slower: 37 s per comparison against the nightly's 60 s request timeout.

## Method

- Command: `pnpm test -- --name ai-bakeoff --manual -- --yes --mode=legacy --max-cost=0.25 --models=google/gemini-2.5-flash-lite,openai/gpt-6-luna,anthropic/claude-haiku-5.5,deepseek/deepseek-v4.1-flash` on Node 22.
- `--mode=legacy` uses the prompts, override context, output budgets and response schemas that the nightly sends. It skips grounding verification. The default grounded mode failed before any model call because `@logtape/logtape` in the `logging` category has no current verified grounded facts.
- Fixed sample: 3 comparisons (`ava-vs-cypress`, `got-vs-superagent`, `jspdf-vs-pdfkit`), 4 package summaries (`winston`, `@rslint/core`, `ultracite`, `@vercel/remote-rush`) and 1 category overview (`logging`).
- Checks: response schema, the nightly content-shape validators, and the `@rslint/core` novelty check (Go and typescript-go, not Rust).
- Candidates ran at reasoning effort `none`. Gemini ran without a reasoning parameter, as the nightly did at the time.
- One sample per task, no retries. The first run did not print shape violations; later runs print them and the 429 metadata.
- The run reads the database and writes nothing.

## Results

| Model                          | Pass | Failures                 | Est. cost | Comparison time | Package time | Output tokens | Reasoning tokens |
| ------------------------------ | ---: | ------------------------ | --------: | --------------: | -----------: | ------------: | ---------------: |
| `google/gemini-2.5-flash-lite` |  7/8 | shape: winston           |   $0.0041 |       6.7–8.9 s |    3.2–4.9 s |      402–1694 |              0–2 |
| `openai/gpt-6-luna`            |  8/8 | none                     |   $0.0095 |     37.0–37.5 s |  19.3–21.6 s |      249–1559 |                0 |
| `anthropic/claude-haiku-5.5`   |  5/8 | shape: all 3 comparisons |   $0.0077 |      9.7–10.0 s |    7.4–8.3 s |      564–1878 |                0 |
| `deepseek/deepseek-v4.1-flash` |  8/8 | none                     |   $0.0272 |      8.7–16.2 s |   5.3–10.3 s |      359–1834 |                0 |

- Total estimated spend: $0.0485 of the $0.25 cap. There were no `SKIP` lines and no errors. Every response ended with `finish=stop`.
- Costs come from the harness price table, not from OpenRouter billing. gpt-6-luna and deepseek-v4.1-flash use their highest endpoint price, so their figures are upper bounds.
- All four models passed the `@rslint/core` novelty check.

## Follow-up runs

The harness now prints shape violations and the OpenRouter `error.metadata` of failed calls. `--tasks=<label,...>` limits a run to some tasks.

- Run 2 (gemini and haiku, $0.0081): haiku failed the same 3 comparisons, each with one violation, `verdict has N words, expected at least 550` (N = 464, 476, 440). Its other 5 tasks passed. Gemini got 429 on all 8 requests.
- Run 3 (gemini only, $0.0008): the first comparison passed, then the other 7 requests got 429.
- Runs 4–8 (gemini, `--tasks=winston`, $0.0016): 4 passed with no violation and 1 got 429.

## 429 source

Every 429 had the same metadata:

```json
{
  "raw": "google/gemini-2.5-flash-lite is temporarily rate-limited upstream. Please retry shortly, or add your own key to accumulate your rate limits: https://openrouter.ai/settings/integrations",
  "provider_name": "Google AI Studio",
  "is_byok": false,
  "provider_error_code": "429",
  "limit_source": "upstream_provider_shared_pool",
  "remedy_hint": "Retry shortly, add your own provider key (https://openrouter.ai/settings/integrations), or route to another provider with provider routing: https://openrouter.ai/docs/features/provider-routing"
}
```

- The limit is on the pool that OpenRouter shares across its users at Google AI Studio. devpick's request rate does not cause it, and lower concurrency does not fix it.
- Provider routing does not help: Google AI Studio is the only OpenRouter provider for this model.
- The remaining fixes are an own Google AI Studio key in OpenRouter (BYOK), or a different model. Whether a new key can still use this model was not verified.
- In the same window, haiku had no 429s.
- The nightly truncates the metadata to 300 characters, which cuts off `limit_source` and `remedy_hint`.

## Outcome

- The switch set `openai/gpt-6-luna` with reasoning effort `none` for the `default` and `tier1` entries. The legacy-mode bake-off repeat passed 7/8; the failure was a bundle-size metric claim, which the nightly's correction retry covers.
- Latency was 38–46 s per comparison alone and 41–50 s with 4 parallel requests, under the 60 s request timeout.
- A one-off local regeneration produced 635/635 comparisons, 237/238 package summaries and 45/45 categories for $0.74 of the $1.50 cap, with no fallback calls and no 429s. yarn failed shape validation twice and was regenerated by a manual nightly run.
- Discovery category classification moved to luna after its own bake-off: `docs/research/classification-model-bakeoff-2026-10-21.md`.
