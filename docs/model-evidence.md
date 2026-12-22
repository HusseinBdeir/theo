# Reading THEO model recommendations

In **Model guide → Model performance**, choose a host and filter by project and task. The host uses the last 90 days of local history. The comparison appears only when the leading benchmark candidates have a common measure and direct comparisons. A missing or day-old benchmark cache, disabled personal ranking, or missing overlap leaves the guide unchanged.

Expand **Early recommendations** to see each model's score, effort and number of independent assignments. A score of 50 on the benchmark scale means an even head-to-head result against the other candidates. Test pass rates appear separately.

## Which model can run this task?

Choose a task and a **Workload** in the guide or model picker. The workload narrows the comparison to models allowed for that kind of work. If a draft mentions training or specialized kernels, check the scope before applying a suggestion. The Hub checks the assignment again at launch.

**Best for the work** is the highest-ranked choice for the task after applying workload restrictions, required tools, context and supported effort. **Best available** uses the same order and the selected host's current account checks. A quota change can affect availability without changing the quality comparison. A missing or outdated host check leaves availability unverified. An older host can still show the published comparison.

On a phone, **Auto** can use the host’s recommended model and effort for a new draft. An explicit model choice takes precedence. Recheck the workload if you change the assignment. If the catalog, host or draft changes after a suggestion appears, refresh the guide before applying it.

For example, a Quick task can show a different available model when the top choice has exhausted its quota. Check the reason and host before launching. If a checked plan needs a different route, update the assignment and check the plan again. Opening a comparison never switches your account or sends a draft.

The hourly report contains aggregate evidence. Live availability expires after two minutes and becomes unverified when the host disconnects. The authenticated host supplies live availability. Keep prompts, account details and local project outcomes out of the shared report.

## Choosing a comparison

In **Model guide / Benchmarks**, the Task menu groups three kinds of questions.

- **Recommendations** compares the leading model with a peer for each general task.
- **Workload restrictions** shows exclusions for LLM training, pretraining research and specialized AI kernels. Check support means the guide has no confirmed answer about eligibility.
- **Published comparisons** shows every available test for the chosen kind of work. Filter by model to keep only tests that include it. Other models in those tests remain visible for comparison.

Task types count menu options. Benchmark rows count published results across all models and publishers. Several rows can cover one task. The available comparisons depend on the host report. Browsing these views does not change routing or local ratings.

## Reading public results

The host totals above Model results cover all projects. Check History coverage for excluded sessions. A session can supply timing or test signals without a verified quality rating. Use Session feedback to record an outcome you have checked.

In Benchmarks, compare percentages within one publisher's row. The [Anthropic release](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6) used XHigh for Opus and Sonnet on FrontierCode Main. Displayed effort is a recommendation for THEO, not the setting of every test.

THEO prefers XHigh for Opus, for models below the provider frontier and when the tier is uncertain. Other verified frontier models use task-specific effort. Check the displayed fallback when a route has fewer levels or fixed effort. Explicit settings and required job rules still apply. Ask for specific tests and check the evidence. [Effort affects tool use](https://platform.claude.com/docs/en/build-with-claude/effort) without guaranteeing a check. Before planning LLM training use `theo_model_choice.py --workload llm-training`. The general guide does not inspect prompts. Anthropic [limits pretraining research](https://www.anthropic.com/news/expanding-safeguards-ai-research). Ordinary ML and inference are separate use cases.

## How much do sessions count?

The smallest independent sample across candidates determines the starting weight. One to four assignments give 10%, five to fourteen give 20%, fifteen to twenty-nine give 40%, thirty to forty-nine give 60%, and fifty or more give 80%. Without shared evidence the guide keeps all the weight.

The preview uses the strongest source shared by the candidates. These multipliers are provisional.

| Shared evidence | Multiplier |
| --- | ---: |
| Verified outcomes, including owner ratings and independent review | 100% |
| Task-specific acceptance test tied to the revision | 90% |
| Independent retrospective review tied to the revision | 60% |
| First recognized test summary after an observed edit | 20% |
| Session completion or usage alone | 0% |

For example, three independent assignments with only inferred tests give 10% × 20% = 2% personal weight. The remaining 98% comes from benchmarks. A test may fail by design. Test coverage and task difficulty may differ. A small lead in an early comparison does not establish that a model is better.

## What gets collected

The hourly local scan matches recognized test commands to recorded tool results. An observed test command gives an initial coding label. Unknown difficulty stays unknown. A later recognized edit clears the latest observed check. The first test signal stays separate. Missing or truncated summaries may leave a run unscored. Only derived fields enter the evaluation database. No commands, transcripts or test logs are copied into it.

Use **Session feedback** to correct the task and difficulty when rating the work. Exclusions remove the session from scoring. The current session can be rated once it has been imported. **Privacy and routing** controls collection, ranking and project history.

## Local integrations

A trusted local runner can submit a boolean `taskTest` or `retrospective` through the Hub's existing `evaluation-store.js --record-gate` command on standard input. Include `provider`, `sessionId`, `sourceAt` (the imported timestamp in milliseconds), `project`, `model`, `effort`, `task`, `complexity` and `revision` (commit hash). For a retrospective verdict, supply a distinct `reviewerModel` and independently verify the reviewer and revision before submitting. Only report outcomes that the runner actually checked. A generic process exit or deployment does not establish task acceptance.

These additional signals only affect previews. Automatic selection still requires an enabled pilot, known difficulty, at least 15 independent assignments per candidate with a shared verified measure, and the existing quality, uncertainty and eligibility checks.
