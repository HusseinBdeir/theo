# Reading THEO model recommendations

In **Model guide → Model performance**, choose the host that ran the work. Start with the last 30 days or select 7 or 90 days. Filter by project, task, difficulty, provider, model or reasoning effort. Expand a model to see which sessions and settings contributed. Separate versions keep separate records.

**History** retains older or inactive models within the 90-day window. Search there for previous versions. **Available to try** shows current options without matching usage. A temporary account or quota problem can make a current model unavailable. If the picker is stale, its status stays unknown.

## Early comparisons

On an updated host, the preview uses the selected dates and filters. Every comparison needs current, usable picker routes at the recorded effort, a common measure and direct comparisons. A missing or day-old benchmark cache, disabled personal ranking, or missing overlap leaves the guide unchanged.

Expand **Early recommendations** to see each model's score, effort and number of independent assignments. A score of 50 on the benchmark scale means an even head-to-head result against the other candidates. Test pass rates appear separately.

## Which model can run this task?

Choose a task and a **Workload** in the guide or model picker. The workload narrows the comparison to models allowed for that kind of work. If a draft mentions training or specialized kernels, check the scope before applying a suggestion. The Hub checks the assignment again at launch.

When the same model and effort win both checks, the guide shows one recommendation with availability. A change in model or effort reveals both choices and the reason.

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

Changing **Compare with** leaves the recommendation in place. For Quick tasks the preset match comes first. When matches tie, THEO compares reference rates using four input tokens per output token. A missing rate stays unknown. Published prices do not measure subscription usage, response time or quality.

The offline audit requires complete measurements across independent assignments. It treats an efficiency difference as meaningful only if the lower end of a 95% bootstrap interval shows at least a 5% saving. This preview has no effect on live selection.

For example, Luna has a preset Quick tasks preference and Helium has provider speed guidance. With those inputs, task fit decides the comparison even if the rates reverse. A coding benchmark cannot establish which one finishes routine work faster.

## Reading public results

The model totals follow the selected filters. History coverage reports all projects on the host, including reasons for excluded sessions. First response and active work cover all measured sessions, including unsuccessful ones. Accepted completion times exclude interruptions, errors and rollbacks. A session can supply timing or test signals without a verified quality rating. Use Session feedback to record an outcome you have checked.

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

For example, three independent assignments with a confirmed task and only a first test result give 10% × 20% = 2% personal weight in the preview. The remaining 98% comes from benchmarks. If the task itself was inferred from a test run, the assignment stays out of this preview until confirmed. A test may fail by design. Test coverage and task difficulty may differ. A small lead in an early comparison does not establish that a model is better.

## What gets collected

The hourly local scan matches recognized test commands to recorded tool results. An observed test command suggests Coding. An explicit task from a release check or an exact review receipt supersedes that suggestion. An owner correction takes precedence. Unknown difficulty stays unknown. A later recognized edit clears the latest observed check. The first test signal stays separate. Missing or truncated summaries may leave a run unscored. Only derived fields enter the evaluation database. No commands, transcripts or test logs are copied into it.

Suggestions are display-only. The first rubric uses the type and number of edited files. It can suggest UI, systems or code for a clear pattern of file types, and review for repeated inspections without edits. One or two implementation and test files suggest low difficulty, three through seven medium and eight or more high. Mixed or weak signals can leave a field blank. Confirm or correct the labels in **Session feedback** independently of a quality rating. Undo rating preserves saved labels. Setting a task to Unclassified or a difficulty to Unknown clears that label. Interrupted work and other exclusions stay out of scoring. The current session can be rated once it has been imported. **Privacy and routing** controls collection, ranking and project history.

Time to first response, estimated active time and completion time cover different intervals. The active estimate ignores long gaps. The accepted median and accepted tokens include only successful work without recorded errors, interruptions or regressions. The expanded card lists the measurement methods and separate activity figures that can include failures and unverified sessions. Compare matching methods and sample sizes. Subscription figures require a direct meter for the assignment. A shared balance change and a published API price both leave that field unknown.

## Local integrations

A trusted local runner can submit a boolean `taskTest` or `retrospective` through the Hub's existing `evaluation-store.js --record-gate` command on standard input. Include `provider`, `sessionId`, `sourceAt` (the imported timestamp in milliseconds), `project`, `model`, `effort`, `task`, `complexity` and `revision` (commit hash). For a retrospective verdict, supply a distinct `reviewerModel` and independently verify the reviewer and revision before submitting. Only report outcomes that the runner actually checked. A generic process exit or deployment does not establish task acceptance.

Run `node evaluation-store.js --dry-run` in the Hub checkout before importing a revised scanner. It reports aggregate coverage and compares unchanged sources twice without updating history. Files that change while it runs are counted separately. Keep unknowns, prior project exclusions and erased sessions intact. Run `node evaluation-store.js` to refresh when collection is enabled. Normal background imports use the same path.

A local gate can supply a directly metered `subscription` object with `used` greater than zero, `unit` equal to `credits`, `requests` or `usd`, `attribution` set to `direct` and `shared` set to false. Only submit a correction count or rollback when the evidence belongs to that revision. A rollback invalidates first-pass success. To correct a mistaken rollback, send a matching gate with `revert` set to true before resubmitting the verdict. Revert withdraws the last submitted update.

These additional test and retrospective signals only affect previews. The automated pilot requires explicit selection. A scoped recommendation can use personal results only for eligible candidates with matching project, task, known difficulty and exact model and effort. It needs at least 15 independent assignments per candidate with a shared verified measure. Related workers and retries count together. Five-point margin checks, quality, uncertainty, recency and serious-defect checks still apply.

## Keeping the comparison current

The existing hourly job checks the picker and the local scan. Downloads normally start after 23 hours so a healthy hourly run can refresh them within a day. A newly verified picker entry can trigger an earlier request. Repeated failures back off from one hour to twelve. A failed download keeps the last accepted values and date. If a few benchmark rows change while the table is intact, the unaffected rows refresh. Held rows retain their original dates and expire individually. A held metric signals an incomplete refresh to the hourly job. A picker change allows one early retry before the usual backoff resumes. A download becomes overdue after 24 hours and stops contributing after 48. A new model name in a public price list does not make it runnable.

Google benchmark tables and the two price feeds are downloaded. OpenAI Astra and Anthropic tables are dated manual snapshots. Review them weekly and when the picker gains a model. Missing results, new labels and changed scales need reconciliation. A new picker family stays outside automatic routing until reviewed. A new version needs its own observations. An explicit model choice still goes through policy, tool, effort and availability checks.

The guide and the command line show when an hourly check last observed a change to the default model or effort. The first check establishes a baseline. The previous and current choices survive rotation of the 72 most recent checks. A personal choice or an account substitution does not change this history. Recent missed runs and differences between the guide and its ranked list appear locally.

A direct comparison uses the same row, version and test setup for both models. Repeated versions of a benchmark family share one vote per peer. A narrow result can change with small score differences. An indirect result lacks a head-to-head test between the leading pair. The guide also checks whether removing one test family changes the winner and whether the preset and evidence-only leaders differ. A role preference can decide a task with no comparable scores. Reference prices cannot tell you which model works fastest.

For visual analysis, DeepMind MKA (Climb WSR) and Video-MME support a narrow Helium lead over Hydrogen in the December 2026 comparison. Neither tests your own screenshots. Use annotated examples with known defects and clean controls for that decision. Coding results are also only a proxy for review quality and long-running systems work.

## Personal labels and follow-up

Choose both a task and difficulty before sending a new independent draft to label it. Leaving either field empty skips the label. The host associates the choice with the actual session and project when they are known. Linked workers, reruns and inferred categories cannot supply independent votes. For a session without a known project, check the import in Model performance. A test run can suggest Coding. Rating the result leaves this suggestion unconfirmed until you select or confirm the task. Correct labels, undo a rating or exclude an interrupted assignment there. The ranking follows the latest correction.

Matched comparisons use the preceding 90 days. Personal evidence can contribute 40% at 15 independent assignments per side, 60% at 30 and 80% at 50. These are upper weights subject to the existing eligibility, quality and uncertainty checks. Usage frequency never determines quality. Collection and ranking settings still apply independently. There are no background model trials.

With collection and ranking enabled the host checks for declines on every scan. It records four weekly comparisons and then compares 30-day windows. A decline of five points in a sufficiently sampled group warrants investigation. A missing comparison means there was too little matching evidence. The aggregate is local and clears when collection or ranking is disabled or affected data is erased.

After a release, inspect the next two hourly runs and the next daily refresh. Compare the current guide with the host and CLI. Check the local files `~/.theo/model-choice/health.json` and `cycles.json` for gaps, source warnings and changes in the seven leaders. Restore only a verified compatible cache on rollback, retaining its original source timestamps. Expired evidence stays expired. Never roll back the private evaluation file over corrections or erasure requests.

## Checking a release

Run the Hub evaluation and guide tests and the app's isolated guide checks. Use the Hub's `node scripts/evaluation-replay.cjs` for an aggregate replay. Verify the signed Hub and live app with a current model, a historical model, an unavailable route and a comparison with limited evidence. Confirm that filters leave the session and account unchanged.

The private report uses version 2 on updated hosts. Older clients can still request the 90-day summary. To roll back, restore the last compatible app and signed Hub through the normal release process and revert the matching guide revision. Keep owner ratings, project exclusions and erasure records. Before restoring a Hub that predates worktree aliases, pause collection. Verify exclusions under both project names before resuming. Leave collection paused if the previous Hub cannot protect the same work.
