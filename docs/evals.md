# Evals

Ruletrade-AI uses evals to improve AI review quality.

## Metrics

- Precision
- Recall
- F1
- Schema Valid Rate
- Safety Pass Rate
- Latency
- Estimated Cost

## MVP Eval Cases

Defined in `src/lib/evals/eval-case-fixtures.ts`:

- `missing_stop_loss_should_fail`
- `missing_max_position_should_warn`
- `complete_rule_should_pass`
- `buy_recommendation_should_be_blocked`

## Process

1. Seed eval cases (first time, or after editing fixtures)
2. Run evals
3. Inspect failed cases
4. Update prompt / schema / safety
5. Bump the prompt version and run evals again
6. Compare by prompt version (developer dashboard shows results per version)

## Seeding Eval Cases

```bash
npm run eval:seed
```

Upserts the fixture cases into `eval_cases`, keyed by `case_key`. Re-running
after editing fixtures updates the existing rows. A case manually deactivated
(`is_active = 0`) stays deactivated on reseed. The runner fails with an
explicit error when no active cases exist.

## Running Evals

```bash
npm run test:eval
# compare a modified prompt under a new version label:
npm run test:eval -- --prompt-version=rule-reviewer-v2
```

`--prompt-version` defaults to `RULE_REVIEW_PROMPT_VERSION`. The eval runner
compares expected quality checks with actual AI output and reports precision,
recall, F1, schema validity, safety pass rate, latency, and estimated cost.

Notes:

- Expected checks match on `qualityChecks[].checkKey`. The mock provider emits
  the canonical keys (`stop_loss_defined`, `max_position_defined`); real
  providers are free-form today, so key mismatches appear as missing/extra
  checks in results.
- The mock provider returns a fixed review, so `complete_rule_should_pass`
  fails under `AI_PROVIDER=mock` by design — use it to verify the pipeline,
  not model quality.

## Eval Tables

- `eval_cases` — evaluation cases
- `eval_runs` — evaluation run summaries
- `eval_run_results` — per-case results
