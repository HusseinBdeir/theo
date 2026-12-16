# Reading THEO model recommendations

In **Model guide → Model performance**, choose a host and filter by project and task. The host uses the last 90 days of local history. The comparison appears only when the leading benchmark candidates have a common measure and direct comparisons. A missing or day-old benchmark cache, disabled personal ranking, or missing overlap leaves the guide unchanged.

Expand **Early recommendations** to see each model's score, effort and number of independent assignments. A score of 50 on the benchmark scale means an even head-to-head result against the other candidates. Test pass rates appear separately.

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
