# GremlinCrew

**Would your tests notice a one-character bug?** GremlinCrew changes a copy of your code, finds mistakes the tests miss and proposes regression tests while you’re away. In the morning you get a report showing what improved, what failed and what still needs review.

[Try the demo](#quick-start) · [Check recovery](#pull-the-plug-test) · [Run a shift](#run-with-tirion) · [Inspect the evidence](#evidence-from-real-runs) · [Troubleshoot](#troubleshooting)

[![GitHub Actions](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/workflows/ci.yml)
[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=Dinesh-Sharma2004_GremlinCrew&metric=alert_status)](https://sonarcloud.io/dashboard?id=Dinesh-Sharma2004_GremlinCrew)

## Spot the missing test

Orders placed **before 17:00** ship today. The [existing tests](example/test/dispatch.test.js) check 10:00 and 19:00. Both pass even if someone changes the cutoff.

```diff
- return hour < 17 ? 'today' : 'tomorrow';
+ return hour <= 17 ? 'today' : 'tomorrow';
```

<details>
<summary><strong>Which hour exposes the mistake? Click to reveal the test.</strong></summary>

At exactly **17:00**, the [original function](example/src/dispatch.js) returns `tomorrow`. The altered version returns `today`. One assertion distinguishes them.

```js
assert.strictEqual(dispatch(17), 'tomorrow');
```

[Stryker](https://stryker-mutator.io/docs/stryker-js/introduction/) calls each deliberate change a **mutation**. A change that passes the tests *survives*. A new test earns credit when it fails on that change and passes on the original. A survivor points to a possible test gap. It can also be an equivalent change.

</details>

## Quick start

Install **Git** and **Node.js 22.18 or later** with npm. CI uses Node 24. Start in a folder where you can create a new checkout. The demo needs no account, API key, target repository or `.env` file.

```sh
git clone https://github.com/Dinesh-Sharma2004/GremlinCrew.git
cd GremlinCrew
node --version
git --version
npm ci --ignore-scripts
npm run demo -- --id first
```

Open **`runs/first/index.html`** in your browser and select `src/dispatch.js`. The demo uses a fixed input with real Omega, Node tests and Stryker. [Live mode](#run-with-tirion) asks Tirion to design inputs.

| Check | Expected in the demo |
| --- | --- |
| Mutation detection | 6 of 7 before → 7 of 7 after |
| Suite passes | 3 of 3, with only the test added |
| Decision | `held` because publication is off and no PR gate was requested |

<details>
<summary><strong>Open the report from a terminal or check the result without a browser</strong></summary>

Choose the line for your operating system, from inside `GremlinCrew`.

```powershell
# Windows PowerShell
Start-Process .\runs\first\index.html
```

```sh
# macOS
open runs/first/index.html
# Linux desktop
xdg-open runs/first/index.html
```

This check works in PowerShell and POSIX shells. Expect `held 3 1 100` for status, suite passes, additional mutations detected and final score.

```sh
node -e "const r = require('./runs/first/report.json').rows[0]; console.log(r.status, r.passes, r.verdict.gains.length, r.verdict.newScore)"
```

Repeat `npm run demo -- --id first` to reuse the completed run. Change `first` to `second` to start fresh. Run `npm test` to check GremlinCrew itself.

</details>

## How the crew works

[Omega](https://github.com/future-agi/omega) coordinates [five roles](src/workflow.mjs). In live mode, Author calls [Tirion Build](https://www.tirioncode.com/). The other four roles use deterministic checks.

```mermaid
flowchart TD
    S["Scout · rank files and run the original tests"] --> G["Gremlin · introduce mutations with Stryker"]
    G --> Q{"Conclusive survivor?"}
    Q -->|Yes| A["Author · propose test inputs with Tirion"]
    A --> J["Judge · verify the test and rerun Stryker"]
    Q -->|No| R["Reporter · save the decision and evidence"]
    J --> R
```

Scout ranks files using Git history, available SonarQube findings and prior results in automatic mode. The crew works on an isolated checkout of a pinned commit. Each role saves the data the next role needs. [Follow a file through the implementation](src/crew.mjs).

<details>
<summary><strong>What qualifies a test for review?</strong></summary>

- Author supplies JSON data. The [compiler](src/author.mjs) controls the executable test, path and assertions. With `--deep`, a child process first tries a case on the original and the exact replacement. Each probe has a four-second limit.
- [Judge](src/judge.mjs) checks that only the generated test changed, runs the whole supported suite three times and compares identical mutation sets. The score must rise with no lost detections. Timeouts, build failures and gains limited to string literals block approval.
- Fractional scalar results use the smaller of `1e-12` and `1e-10 × |expected|` as tolerance. Integers, zero, arrays and objects use strict comparisons. Review expected values separately, especially errors, random data and floating-point edge cases.
- `--characterize` asks for inputs only and records the current output. These tests can preserve existing bugs. Review the intended behavior before accepting them.

</details>

## Pull-the-plug test

```sh
npm run recovery
```

The [drill](scripts/recovery.mjs) starts its own example worker, stops it during Judge after the third suite pass, and starts another process with the same ID. Look for `resume`, four `reuse` events and **Recovery passed**. The baseline, proposal and mutation retest should each run once.

<details>
<summary><strong>Verify the saved checkpoint independently</strong></summary>

Replace `recovery-123456789` with the actual ID printed at the end of the drill.

```sh
npm run verify-log -- recovery-123456789 --recovery
```

Expect `RECOVERY OK`, `0 repeated steps` and `4 reused`. Judge resumes unfinished work. Only a result already written to disk is reusable. An interrupted model call or Stryker pass may need to run again.

To try a manual interruption on a trusted [live target](#run-with-tirion), run the following command. Wait for a completed step inside a file, then interrupt the worker with Ctrl+C. Let any in-flight child exit. Run the **same command** again.

```sh
npm run crew -- --config gremlin.config.json --no-publish --id plug-1
```

After completion, use `npm run verify-log -- plug-1 --recovery`. Stopping between files may leave no in-file step to reuse. A run with a restart is separate from uninterrupted overnight evidence.

</details>

## Evidence from real runs

| What to inspect | What happened | Evidence |
| --- | --- | --- |
| Unattended shift | 8 hours, 100 of 104 files completed, 4 left at cutoff | [Timestamped log](runs/public-night-02/report.json) |
| Separate completed shift | 104 files in 119 minutes. Manual review recommended 7 of 23 held patches. | [Log](runs/public-night-03/report.json) · [Review](REVIEW.md) |
| Generated tests | `logit.js` went from 10/14 to 14/14. A supervised scan passed. | [PR #1](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/1) · [Scan](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50607114282) |
| Reliability repairs | The benchmark went from 31 open reliability issues to zero and from C to A. | [PR #2](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/2) · [Checks](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50629871967) |
| One preauthorized merge | `jenks.js` improved from 60% to 90% detection on the fork. | [PR #3](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/3) · [Main checks](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50633673543) |

### Verifying a run

Test the included [public log](runs/public-night-02/report.json) without running a model or waiting overnight.

```sh
npm run verify-log -- public-night-02
```

```text
UNATTENDED OK: 8.0h, longest silence 4.6 min, 0 repeated steps, 0 reused
```

<details>
<summary><strong>What exactly does this prove?</strong></summary>

The filtered log contains 4,891 events from December 18 at 20:24 UTC to December 19 at 04:24 UTC, 2026. It records 23 clean files, 76 rejected attempts, one locally held patch and zero file errors. The target had no SonarQube gate configured for this run. The [older excerpt](runs/overnight-evidence.log) covers only the first 84 files.

The [verifier](scripts/verify-log.mjs) checks the recorded timeline for at least six hours without resumes, no progress gap over 15 minutes, consistent counts, at least one finished file, no final errors and no repeated completed steps. Replace `public-night-02` with a local run ID to check another report. The verifier checks event consistency. It cannot establish who was at the keyboard.

The public exports omit private source copies, model responses and local checkpoints. They support inspection and verification. To resume work you need the original local run directory.

</details>

[Build record](BUILD.md) · [Detailed evidence](EVIDENCE.md) · [Demo walkthrough](DEMO.md) · [Project quality gate](https://sonarcloud.io/dashboard?id=Dinesh-Sharma2004_GremlinCrew)

## Run with Tirion

**Use a trusted target.** Its tests and imports run with your OS permissions. Use a disposable environment without production credentials. A live run sends selected source excerpts, mutation details and feedback to your configured model.

1. Install the [Tirion CLI](https://www.tirioncode.com/), choose a provider and sign in. Check that `tirion --prompt "Reply READY"` succeeds. Live calls use your provider quota.
2. From the GremlinCrew root, clone the public benchmark into a **new** sibling folder. Use the full history so the pinned revision is available.

```sh
git clone https://github.com/simple-statistics/simple-statistics.git ../GremlinTarget
git -C ../GremlinTarget checkout --detach cc130a5adac67d13fe775d98739b6692aaee379a
git -C ../GremlinTarget rev-parse HEAD
```

3. Confirm the printed commit matches the hash above. Leave `GREMLIN_TARGET` unset for this benchmark. Respect the [upstream contribution policy](https://github.com/simple-statistics/simple-statistics/blob/main/CONTRIBUTING.md). Keep generated changes local or on a fork you control.
4. Choose **one** command. The crew selects files and prepares prompts automatically.

| Goal | Command | Scope |
| --- | --- | --- |
| Check the setup | `npm run pilot` | One automatically selected file, fresh ID, 30-minute budget |
| Start a shift | `npm run night` | Deep checks, up to 200 files or eight hours by default |
| Supervise the queue | `npm run watch` | Check now and every ten minutes while the terminal stays open |
| Check reliability only | `npm run repair` | Requires the target’s SonarQube project and matching analyzed revision |

These modes keep patches local. A pilot can finish without a model call if there is no eligible survivor. The time budget controls when new work can start. An active check may finish later. A short queue can finish early.

<details>
<summary><strong>Choose a specific file or use your own checkout</strong></summary>

For a focused test or an explicit queue, pick a fresh ID for each new experiment.

```sh
npm run crew -- --target ../GremlinTarget --file src/approx_equal.js --id equality --no-publish
npm run crew -- --target ../GremlinTarget --id night-one --hours 8 --limit 104 --deep --no-publish
```

The approximate-equality example includes a focused boundary hint. It illustrates the workflow with assistance. Live model results can vary.

For your own repository, copy [.env.example](.env.example) to an ignored `.env` if you do not already have one. Set `GREMLIN_TARGET` to the trusted checkout. Leave optional keys blank until needed.

```dotenv
GREMLIN_TARGET=../my-project
GREMLIN_LIMIT=5
GREMLIN_HOURS=1
```

`GREMLIN_TARGET` overrides the automatic benchmark pin. `GREMLIN_MODEL_LABEL` records a label only. Select the provider in Tirion. Use `TIRION_BIN` for an absolute CLI path. The [scheduler](#optional-host-schedule) reads its own JSON configuration.

</details>

## Read the morning report

Open `runs/<id>/index.html` for the file-by-file report or `brief.md` in the same directory for the short handover. The CLI prints the report path. Keep the raw run folder private because it contains source copies and Git data. Click a file to compare the mutation, proposed test and verdict.

| Decision | Meaning | Next step |
| --- | --- | --- |
| `clean` | Existing tests caught all measured mutations. | Revisit when the source changes. |
| `held` | Local checks passed. Publication is off or the matching gate is pending. | Inspect the expected result and gate evidence. |
| `rejected` | The candidate or baseline failed a check. | Read the reason before retrying. |
| `error` | The crew could not finish the file. | Check the unchanged suite, provider and logs. |
| `ready` | The draft passed the required verification. | Review the PR under the selected publication policy. |

<details>
<summary><strong>Read a log line and find its supporting files</strong></summary>

- `events.jsonl` at the run root records the queue. `file_done` finishes one file. `shift_finished` includes remaining work, so check that count before claiming full coverage.
- `<key>/events.jsonl` traces the roles. `start` with `step` set to `baseline` begins Stryker on the unchanged suite. `mutants` reports how many changes survived. `checkpoint` records the next role. `reuse` loads a previously saved result.
- `report.json` combines events and file results. `<key>/receipt.json` holds a single file’s decision. For eligible deep runs, `follow-up/index.html` lists retries and their outcomes.

</details>

### Omega Studio

After setting up the pinned benchmark and Tirion, launch [Omega Studio](studio/README.md) from the repository root.

```sh
npm exec --package=@future-agi/omega@1.5.0 -- node studio/start.mjs
```

Open the **private link printed in your terminal**. Choose **Fit all** to see the workflow. Use **File inspector → Open report.json** to explore a local CLI run. **Single-file demo** starts a separate Studio check. Opening Studio alone does not launch a shift.

[Studio setup](studio/README.md#enhanced-studio) · [Compare 28 edge cases](studio/README.md#edge-cases) · [Workflow definition](omega.workflow.mjs)

## Troubleshooting

| What you see | What to do |
| --- | --- |
| PowerShell blocks `npm.ps1` | Use `npm.cmd` in place of `npm`. Check `node --version` and run from the folder containing `package.json`. |
| The demo returns immediately | A completed run already owns that ID. Open its report or choose a new ID. |
| `Target already locked` | Check for another worker on that checkout. Let it finish or stop it normally. The crew can reclaim a stale lock after the owner exits. |
| `Target revision or settings changed` | Resume with the original checkout, commit, settings, ID and Sonar project. Use a fresh ID for a changed experiment. |
| `shift_blocked` or empty Tirion output | Check the CLI path, provider sign-in and available quota. Restore access and rerun the same command within budget. A pilot always starts fresh. |
| Missing Studio key or blank page | Start the [enhanced launcher](studio/README.md#enhanced-studio) from the project root and use its printed private URL. Keep the key out of screenshots and logs. |
| `held` or no SonarQube check | This is expected in a local run. For a draft, check the target project, GitHub app access, PR analysis and the exact commit under review. |

## Unattended runs

[Follow-up](#automatic-follow-up) · [Scheduling](#optional-host-schedule) · [Source repairs](#source-repairs-from-sonarqube) · [Fork authorization](#approve-one-shift-at-startup) · [Quality gates](#optional-github-and-sonarqube-cloud)

For everyday use, start with [`npm run night`](#run-with-tirion). The [watcher](scripts/watch.mjs) runs a check every ten minutes, skips a live owner and stops restarting a shift after five consecutive failed launches. Ctrl+C stops the foreground supervisor. It installs no service.

### Automatic follow-up

<details>
<summary><strong>How the crew handles failed probes, timeouts and provider outages</strong></summary>

On a local deep night or scheduled shift, the crew scans its own saved receipts. It records the reason before taking action. No developer prompt or hand-written file list is needed.

| Finding | Automatic action | When the crew stops |
| --- | --- | --- |
| Invalid inputs, failed probes or a weak test | Recheck documented types, retain usable cases and send the failure to Tirion. Probe up to three surviving behavioral mutations in each round. | Two rounds, the time budget or a verified result. An older worker blocked entirely by a now-corrected response format can receive one migration attempt. |
| Timed-out mutation | Replay just that replacement in a disposable checkout with a 192 MB heap and a 5.5 second timeout. Restore the source on exit. | A repeat timeout or incomplete result blocks the file. Only conclusive replays qualify for a fresh Stryker baseline. |
| Provider failure | Keep checkpoints and wait before retrying. | Follow-up waits are bounded. Expired credentials still require sign-in. |
| Delayed PR analysis in an explicitly published run | Recheck the verified tree and the current PR head. Send a confirmed failed draft gate to Tirion under the original revision limit. | Five additional gate checks, a changed tree, a closed PR or the deadline. |

Open `runs/<id>/follow-up/index.html` for the decision and current outcome for each file. The original shift log and the follow-up journal are separate. A locally verified patch must improve mutation detection with no lost detections, pass the complete supported suite three times and stay within the test-only diff. Review the expected behavior before merging. Only the separate fork-specific overnight command supports preauthorized merging. An unchanged suite failure, an unsupported function or no remaining behavioral survivor can block a repair. Characterization and fixed demos are outside this pass.

</details>

### Optional host schedule

<details>
<summary><strong>Set up cron or Windows Task Scheduler</strong></summary>

For scheduled shifts, edit [gremlin.config.json](gremlin.config.json). The supplied config keeps patches local. Only enable publication for [a repository you control](#optional-github-and-sonarqube-cloud) with both credentials configured. The target defaults to `../GremlinTarget`, the limit is 104 files, and the budget is eight hours. The scheduler uses local time. The CLI accepts `id`, `target`, `file`, `limit`, `hours`, `deep`, `publish` and `characterize` from the JSON. Command-line options take precedence. Only the scheduler reads `start.hour`.

```sh
# Immediate local check using the same settings, with publishing disabled
npm run crew -- --config gremlin.config.json --no-publish --limit 1 --id local-check
# One scheduling check, including recovery of unfinished scheduled work
npm run shift
```

Use a local JSON config in this folder or a subfolder. For external configurations, set `GREMLIN_CONFIG_ROOT` to the approved directory. CLI target checkouts resolve inside the workspace or its parent, including `../GremlinTarget`. Set `GREMLIN_TARGET_ROOT` to an additional trusted parent for checkouts elsewhere. Config files must be ordinary JSON files with simple names made of letters, digits, dots, underscores and hyphens. Symlinks and traversal outside these locations are rejected. Only configure repositories whose tests you trust.

Put this line in your crontab, replacing both absolute paths. Ensure Tirion and Git are available to the scheduled user.

```cron
*/10 * * * * cd /abs/path && /abs/node scripts/nightly.mjs >> runs/nightly.out 2>&1
```

On Windows, use Task Scheduler to run the absolute path to `node.exe` with argument `scripts/nightly.mjs`. Set **Start in** to the repository root, repeat every ten minutes indefinitely starting on the hour and prevent overlapping instances. Keep the machine awake. Use your own host for overnight work.

The first check during 23:00–23:09 starts a shift. The marker `runs/.active-shift` stores the local date, UTC-based ID and restart count. A live PID prevents a second worker. A later check resumes unfinished work within budget even outside the start window. Once its budget expires the next scheduled night starts a fresh plan. The prior log and checkpoints stay intact. After five restarts the scheduler stops with exit code 1. Inspect the logs and correct the failure before retiring that marker. Temporary provider failures retry after five and ten minutes within the original budget. Quota, access and configuration failures stop the queue immediately. A provider block leaves a partial report and a shift_blocked event. Scheduled retries pause until the next night. After restoring access, rerun the same night command to resume within budget. The one-file pilot always starts fresh. Keep the same checkout, HEAD, settings and Sonar project for a resume. The original file queue stays closed. The supervisor checks for unfinished follow-up within the same budget.

The optional HTTPS webhook in [.env.example](.env.example) sends a compact summary to Discord or a service accepting a JSON `text` field. It includes file names, outcomes and review links. A successful delivery creates `report.sent`. Inspect `runs/<id>/index.html` and `brief.md` locally for full details.

</details>

### Source repairs from SonarQube

<details>
<summary><strong>See which reliability issues the crew can repair</strong></summary>

The supervisor checks the configured project for open reliability findings before each local shift check. Use `npm run repair` to check once without starting a mutation shift. Set `GREMLIN_TARGET` to a trusted local checkout and `SONAR_PROJECT_KEY` to its own project in the ignored `.env`. The Git revision must match the latest Sonar analysis. The watcher reads local commits. It never pulls unreviewed remote code.

Omega coordinates a separate workflow in `runs/reliability-*/`. Scout groups the issues by file. Gremlin verifies the original checkout in isolation. Author prepares constrained edits and asks Tirion for an approval or a hold. Judge compares the diff against the approved changes and reruns the suite three times. Reporter saves `repair.patch` and `receipt.json`. The verification includes Biome, TypeScript where configured, the benchmark's typed examples when present, and a measured LCOV report. Failed checks stop the batch. A follow-up scan reuses completed steps.

| Supported finding | Allowed repair |
| --- | --- |
| S6534 | Shorten a decimal literal only if JavaScript stores exactly the same number. |
| S3403 | Preserve nullish array bounds or clarify an undefined-only documented count default. |
| S8784 | Wrap a supported suite-level exception assertion in a named Node test. |
| S2201 and S905 | Check the type and runtime value of supported numeric examples. |

Unsupported shapes are held. No model output is executed as code. These rules apply to the supported Node project layout. They do not turn an arbitrary finding into permission to rewrite the repository. A patch is local until separately published. For an existing public PR, the read-only check verifies the base, current head, complete changed-file list, matching blobs and Sonar analysis twice before recording gate evidence in `publication.json`. It cannot mark a draft ready or merge it. A passing gate for new code and a new overall project rating require separate analyses.

</details>

### Approve one shift at startup

<details>
<summary><strong>Advanced · authorize one shift on the benchmark fork</strong></summary>

This path is specific to the configured benchmark fork. The quick start, pilot and local night runs do not require these permissions.

For the public `Dinesh-Sharma2004/simple-statistics` fork, set `GREMLIN_TARGET` in the ignored `.env` to a clean, trusted checkout of the fork's analyzed main commit. Sign in to Tirion first. For draft or merge mode, use an owner GitHub login in Git Credential Manager or a private `GITHUB_TOKEN` with fork contents and PR write, checks and status read, and GremlinCrew Actions dispatch access. The [restricted scanner](.github/workflows/overnight-gate.yml) uses the existing GremlinCrew Actions secret `SONAR_TOKEN`. The target test job has no scanner secret.

```sh
npm run overnight -- --hours 8 --mode local
```

Read the scope, then enter the exact approval sentence once. Leave the host awake and connected. The default mode is `local`. Replace `local` with `draft` to publish one candidate for review or `merge` to allow at most one verified PR into the fork's main branch. The older watch, shift and night commands retain their existing permissions.

1. Omega checks open SonarQube reliability issues and runs the local mutation queue against the original revision. Tirion reviews proposed repairs. For a test, the crew checks for a behavioral gain without lost detections, requests a separate Tirion review and verifies the formatted patch again in a clean checkout.
2. The supervisor opens a draft only for a verified candidate. GitHub runs the tests and type checks, then a separate job scans the pinned tree. The supervisor matches SonarQube's PR record and gate to the commit and waits for complete GitHub checks. A failed scan gets one retry.
3. In merge mode, the supervisor promotes the draft and checks again. The merge preview must have the tested tree and expected parents. If main moves, the crew can rebuild twice, preserve unrelated changes and rename a colliding new test. A changed subject, overlapping edit, requested changes or unresolved failure holds the PR. The crew never force-pushes.
4. After a merge, the crew verifies the resulting commit and runs the hosted checks on main. Further work stays local. A later authorized run can fetch an isolated checkout of a consecutive verified merge. An unfamiliar main commit requires review.

Open `runs/<id>/morning.html` for progress, the PR decision, mutation gains and hosted evidence. The per-file work record is under `runs/<id>-work/`. A completed PR decision can appear while the worker is still processing files. The supervisor retries interrupted workers with increasing delays. If the supervisor itself stops, resume with the same ID. Resuming preserves the cutoff and merge allowance. Substitute your actual ID for `RUN_ID`.

```sh
npm run overnight -- --resume RUN_ID
npm run overnight -- --stop RUN_ID
```

Stopping revokes further writes and prevents new work. An operation already in flight can finish. The local account, checkout and private run directory must be trusted. Run code only from a repository you trust. Use branch protection for server-side enforcement. GitHub's merge API pins the PR head, and main can still move in the interval between the last check and the merge. The subsequent tree and parent comparison makes that race visible.

</details>

## Target boundaries

Use only a **trusted** repository in a disposable environment. Git isolation protects the original working tree. The checkout provides no OS sandbox. Tests and their imports run with your user permissions. Use an isolated runner without production secrets. Test subprocesses receive a restricted set of system variables. The runner fetches only the chosen commit into each work folder and never installs target-specific package scripts.

Targets should expose synchronous default-export functions with JSON arguments and return values, a flat ESM `src` directory, and tests runnable via `node --test --experimental-test-isolation=none "test/*.test.js"`. TypeScript must run under Node's native type stripping. Only the benchmark's `random-js` runtime dependency is preinstalled alongside the crew. Additional dependencies must already resolve in the isolated checkout. Browser components, complex classes, async APIs and non-JSON values may need another adapter.

Required callback arguments are unsupported. Optional trailing callbacks can use their defaults. For synchronous errors, Author can propose an input with a `throws` object. A child process records the original error name and message. The assertion uses those observed strings. A mutant must return normally or throw a different name or message to distinguish the case. For a documented void function that mutates an input array, the assertion observes the first argument after the call.

## Optional GitHub and SonarQube Cloud

<details>
<summary><strong>Configure quality gates and draft pull requests</strong></summary>

1. Connect the crew repo and your **own** target to [SonarQube Cloud](https://sonarcloud.io). Set the crew repository's Actions variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY`, and secret `SONAR_TOKEN`. The included workflow runs tests and recovery, uploads coverage, waits on the gate and fails if configuration is missing. When using CI analysis, turn off automatic analysis for that same project to avoid duplicate scans. Require the gate in branch protection.
2. The runtime reads the **target** project key and optional Sonar token from `.env`. Scout verifies the latest analysis matches the target Git revision before reading metrics, then confirms the analysis stayed unchanged. Use a separate project for the benchmark. Never point the target at GremlinCrew’s own project. With no key Scout uses Git history and local results. Configure PR analysis and SonarCloud GitHub checks on your target, including draft PRs. A draft with no check stays held.
3. For publication to your own authorized repo, also set `GREMLIN_REPO`, `GREMLIN_BASE`, `GITHUB_TOKEN` and `SONAR_TOKEN`. The token needs contents and pull request write access and checks read access. Use `--no-publish` for local evaluation with the supplied config. Use `--publish` on a real target to enable drafts. The general publisher leaves merging to the team. Only the dedicated overnight command has a fork-specific merge mode.
4. The publisher requires the current remote base commit, checks for an existing branch and PR, writes only the generated test, verifies the remote tree, and opens a draft. It checks the SonarCloud GitHub check on the exact head together with the SonarQube Cloud PR quality gate. Failed analysis goes back to Tirion for up to two revisions. Pending or unverifiable results remain held. The default 24 polls span about six minutes. At closeout the crew rechecks held drafts against the reviewed tree and current head. For an already non-draft PR with no Sonar app check, a read-only check compares the Sonar project, PR URL, source and target branches, exact head and gate across two reads. This cannot promote a draft. A conflicting or incomplete check stays pending.

Keep raw runs private. They contain copies of source files and Git data. Export only reviewed reports and redacted logs. See [BUILD.md](BUILD.md) for the implementation record and [DEMO.md](DEMO.md) for the recording plan.

Run `node scripts/feedback-drill.mjs` to exercise the two-revision cap locally. It uses real Stryker and a simulated failing gate. See [the live fork scan](EVIDENCE.md#test-only-pull-request) for separate hosted evidence.

</details>

## Development tools

[Tirion Build](https://www.tirioncode.com/) with local Qwen3.5-2B planned the workflow and drafted Scout, mutation parsing, Judge and test compilation. Tirion with OpenAI produced Studio controls, an inspector, and drafts for the shift CLI, retry logic, remote gates, scheduler, notification, log verification and test design in this change set. OpenAI’s standalone coding assistant supplied prompts, wrote substantial integration and support code, adapted the earlier RelayProof report, reviewed generated code and ran verification separately. See [BUILD.md](BUILD.md) for the build record and [EVIDENCE.md](EVIDENCE.md) for the earlier review.

[Back to the quick start](#quick-start)
