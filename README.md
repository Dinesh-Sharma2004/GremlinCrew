# Gremlin Crew

Gremlin Crew finds places where a test suite misses a small code change. It asks [Tirion](https://www.tirioncode.com/) for new test inputs, uses [Stryker](https://stryker-mutator.io/docs/stryker-js/introduction/) to check the result, and leaves a test-only patch for review. Five roles run on [Future AGI Omega](https://github.com/future-agi/omega). The team can start a shift without selecting files or writing prompts.

With a configured SonarQube project, the [source repair workflow](#source-repairs-from-sonarqube) also fixes supported reliability issues in an isolated checkout.

### Evidence from real runs

- **[One preauthorized merge](EVIDENCE.md#one-approved-merge-on-the-benchmark-fork)** raised mutation detection for `jenks.js` from 60% to 90%. The crew opened [PR #3](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/3), checked it, merged it and [verified main](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50633673543). See [how to authorize a shift](#approve-one-shift-at-startup).

- **[Merged reliability repairs](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/2)** brought the benchmark from 31 open reliability findings to zero and from C to A. [GitHub Actions](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50629871967) verified all 387 tests and scanned the merged commit.

- **[Eight-hour shift](runs/public-night-02/report.json)** completed 100 of 104 files. The timestamp verifier found no repeated completed steps.
- **[Generated PR](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/1)** raised logit mutation detection from 10/14 to 14/14. All 383 tests passed three times. The [PR quality gate](https://sonarcloud.io/summary/new_code?id=Dinesh-Sharma2004_simple-statistics&pullRequest=1) passed in a supervised scan. The GitHub app check was absent. The later read-only check verified the matching gate without changing the PR.
- **[Completed benchmark shift](runs/public-night-03/report.json)** finished all 104 files in 119 minutes. [Manual review](REVIEW.md) recommended 7 of 23 held patches. The [recording guide](DEMO.md) covers Judge reusing four saved steps on a separate example.

**Example morning brief** (illustrative data)

```text
night-example — 6 of 8 files — 1.2h
ready: 0 · held: 1 · rejected: 3 · clean: 1 · error: 1
Top rejection reasons:
2 × No proposed case distinguished a survivor in the isolated checks
1 × Baseline contains inconclusive mutations
Needs you:
- src/dispatch.js +1 kills pending
Failed:
- src/retry.js (see local report)
Full report: runs/night-example/index.html
```

## Quick start


Use Git and Node.js 22.18 or later. The local development machine used Node 26.13. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm test
npm run demo -- --id first
npm run recovery
```

Open `runs/first/index.html`. It is self-contained. The dispatch example uses a fixed boundary case so it works without a model, network or account. The three suite runs and mutation checks use real Node and Stryker. A local pass is marked **Held** until a draft has matching independent gate evidence.

`npm run recovery` stops its own example worker in Judge after the three test runs and before the second mutation pass. A new process resumes the checkpoint. Assertions verify exactly one baseline, one design and one retest. `node scripts/feedback-drill.mjs` exercises the two-retry cap with real Stryker, fixed examples and a simulated failing gate. Neither drill creates a remote branch.

## Unattended runs

### Approve one shift at startup

For the public `Dinesh-Sharma2004/simple-statistics` fork, set `GREMLIN_TARGET` in the ignored `.env` to a clean, trusted checkout of the fork's analyzed main commit. Sign in to Tirion first. Use an owner GitHub login in Git Credential Manager or a private `GITHUB_TOKEN` with fork contents and PR write, checks and status read, and GremlinCrew Actions dispatch access. The [restricted scanner](.github/workflows/overnight-gate.yml) uses the existing GremlinCrew Actions secret `SONAR_TOKEN`. The target test job has no scanner secret.

```sh
node --env-file-if-exists=.env scripts/overnight.mjs --hours 8 --mode merge
```

Read the scope, then enter the exact approval sentence once. Leave the host awake and connected. The default mode is `local`. Choose `draft` to publish one candidate for review or `merge` to allow at most one verified PR into the fork's main branch. The older watch, shift and night commands retain their existing permissions.

1. Omega checks open SonarQube reliability issues and runs the local mutation queue against the original revision. Tirion reviews proposed repairs. For a test, the crew checks for a behavioral gain without lost detections, requests a separate Tirion review and verifies the formatted patch again in a clean checkout.
2. The supervisor opens a draft only for a verified candidate. GitHub runs the tests and type checks, then a separate job scans the pinned tree. The supervisor matches SonarQube's PR record and gate to the commit and waits for complete GitHub checks. A failed scan gets one retry.
3. In merge mode, the supervisor promotes the draft and checks again. The merge preview must have the tested tree and expected parents. If main moves, the crew can rebuild twice, preserve unrelated changes and rename a colliding new test. A changed subject, overlapping edit, requested changes or unresolved failure holds the PR. The crew never force-pushes.
4. After a merge, the crew verifies the resulting commit and runs the hosted checks on main. Further work stays local. A later authorized run can fetch an isolated checkout of a consecutive verified merge. An unfamiliar main commit requires review.

Open `runs/<id>/morning.html` for progress, the PR decision, mutation gains and hosted evidence. The per-file work record is under `runs/<id>-work/`. A completed PR decision can appear while the worker is still processing files. The supervisor retries interrupted workers with increasing delays. If the supervisor itself stops, resume with the same ID. Resuming preserves the cutoff and merge allowance.

```sh
node --env-file-if-exists=.env scripts/overnight.mjs --resume <id>
node --env-file-if-exists=.env scripts/overnight.mjs --stop <id>
```

Stopping revokes further writes and prevents new work. An operation already in flight can finish. The local account, checkout and private run directory must be trusted. Run code only from a repository you trust. Use branch protection for server-side enforcement. GitHub's merge API pins the PR head, and main can still move in the interval between the last check and the merge. The subsequent tree and parent comparison makes that race visible.

### Local supervisor

After [setting up Tirion and a trusted checkout](#run-with-tirion), run one command to start the local supervisor.

```sh
npm run watch
```

It checks immediately and every ten minutes while the terminal stays open. It starts the local queue, resumes an interrupted worker and skips a live owner. Five consecutive failed launches for a shift stop automatic restarts. Ctrl+C stops the foreground supervisor. No service is installed. Use the scheduled option below for recovery after the host restarts.

For a single unattended run, use `npm run night`. For one automatically selected file, use `npm run pilot`. These commands keep patches local. A new queue ranks files by churn, configured SonarQube findings and previous results for the same revision. A second night command can finish pending work on a completed same-day queue without replaying the original file list.

### Source repairs from SonarQube

The supervisor checks the configured project for open reliability findings before each local shift check. Use `npm run repair` to check once without starting a mutation shift. Set `GREMLIN_TARGET` to a trusted local checkout and `SONAR_PROJECT_KEY` to its own project in the ignored `.env`. The Git revision must match the latest Sonar analysis. The watcher reads local commits. It never pulls unreviewed remote code.

Omega coordinates a separate workflow in `runs/reliability-*/`. Scout groups the issues by file. Gremlin verifies the original checkout in isolation. Author prepares constrained edits and asks Tirion for an approval or a hold. Judge compares the diff against the approved changes and reruns the suite three times. Reporter saves `repair.patch` and `receipt.json`. The verification includes Biome, TypeScript where configured, the benchmark's typed examples when present, and a measured LCOV report. Failed checks stop the batch. A follow-up scan reuses completed steps.

| Supported finding | Allowed repair |
| --- | --- |
| S6534 | Shorten a decimal literal only if JavaScript stores exactly the same number. |
| S3403 | Preserve nullish array bounds or clarify an undefined-only documented count default. |
| S8784 | Wrap a supported suite-level exception assertion in a named Node test. |
| S2201 and S905 | Check the type and runtime value of supported numeric examples. |

Unsupported shapes are held. No model output is executed as code. These rules apply to the supported Node project layout. They do not turn an arbitrary finding into permission to rewrite the repository. A patch is local until separately published. For an existing public PR, the read-only check verifies the base, current head, complete changed-file list, matching blobs and Sonar analysis twice before recording gate evidence in `publication.json`. It cannot mark a draft ready or merge it. A passing gate for new code and a new overall project rating require separate analyses.

### Automatic follow-up

On a local deep night or scheduled shift, the crew scans its own saved receipts. It records the reason before taking action. No developer prompt or hand-written file list is needed.

| Finding | Automatic action | When the crew stops |
| --- | --- | --- |
| Invalid inputs, failed probes or a weak test | Recheck documented types, retain usable cases and send the failure to Tirion. Probe up to three surviving behavioral mutations in each round. | Two rounds, the time budget or a verified result. An older worker blocked entirely by a now-corrected response format can receive one migration attempt. |
| Timed-out mutation | Replay just that replacement in a disposable checkout with a 192 MB heap and a 5.5 second timeout. Restore the source on exit. | A repeat timeout or incomplete result blocks the file. Only conclusive replays qualify for a fresh Stryker baseline. |
| Provider failure | Keep checkpoints and wait before retrying. | Follow-up waits are bounded. Expired credentials still require sign-in. |
| Delayed PR analysis in an explicitly published run | Recheck the verified tree and the current PR head. Send a confirmed failed draft gate to Tirion under the original revision limit. | Five additional gate checks, a changed tree, a closed PR or the deadline. |

Open `runs/<id>/follow-up/index.html` for the decision and current outcome for each file. The original shift log and the follow-up journal are separate. A locally verified patch must improve mutation detection with no lost detections, pass the complete supported suite three times and stay within the test-only diff. A developer still decides whether the expected behavior is correct and whether to merge. No command auto-merges. An unchanged suite failure, an unsupported function or no remaining behavioral survivor can block a repair. Characterization and fixed demos are outside this pass.

### Optional host schedule

For scheduled shifts, edit [gremlin.config.json](gremlin.config.json). The supplied config keeps patches local. Only enable publication for [a repository you control](#optional-github-and-sonarqube-cloud) with both credentials configured. The target defaults to `../GremlinTarget`, the limit is 104 files, and the budget is eight hours. The scheduler uses local time. The CLI accepts `id`, `target`, `file`, `limit`, `hours`, `deep`, `publish` and `characterize` from the JSON. Command-line options take precedence. Only the scheduler reads `start.hour`.

```sh
# Immediate local check using the same settings, with publishing disabled
npm run crew -- --config gremlin.config.json --no-publish --limit 1 --id local-check
# One scheduling check, including recovery of unfinished scheduled work
npm run shift
```

Use a local JSON config in this folder or a subfolder. For external configurations, set `GREMLIN_CONFIG_ROOT` to the approved directory. CLI target checkouts resolve inside the workspace or its parent, including `../GremlinTarget`. Set `GREMLIN_TARGET_ROOT` to an additional trusted parent for checkouts elsewhere. Config files must be ordinary JSON files with simple names made of letters, digits, dots, underscores and hyphens. Symlinks and traversal outside these locations are rejected. Only configure repositories whose tests you trust.

Run `mkdir -p runs` once before enabling redirection. Put this line in your crontab, replacing both absolute paths. Ensure Tirion and Git are available to the scheduled user.

```cron
*/10 * * * * cd /abs/path && /abs/node scripts/nightly.mjs >> runs/nightly.out 2>&1
```

On Windows, use Task Scheduler to run the absolute path to `node.exe` with argument `scripts/nightly.mjs`. Set **Start in** to the repository root, repeat every ten minutes indefinitely starting on the hour and prevent overlapping instances. Keep the machine awake. Use your own host for overnight work. [GitHub-hosted jobs have a six-hour execution limit](https://docs.github.com/en/actions/reference/limits).

The first check during 23:00–23:09 starts a shift. The marker `runs/.active-shift` stores the local date, UTC-based ID and restart count. A live PID prevents a second worker. A later check resumes unfinished work within budget even outside the start window. Once its budget expires the next scheduled night starts a fresh plan. The prior log and checkpoints stay intact. After five restarts the scheduler stops with exit code 1. Inspect the logs and correct the failure before retiring that marker. Temporary provider failures retry after five and ten minutes within the original budget. Quota, access and configuration failures stop the queue immediately. A provider block leaves a partial report and a shift_blocked event. Scheduled retries pause until the next night. After restoring access, rerun the same night command to resume within budget. The one-file pilot always starts fresh. Keep the same checkout, HEAD, settings and Sonar project for a resume. The original file queue stays closed. The supervisor checks for unfinished follow-up within the same budget.

The optional HTTPS webhook in [.env.example](.env.example) sends a compact summary to Discord or a service accepting a JSON `text` field. It includes file names, outcomes and review links. A successful delivery creates `report.sent`. Inspect `runs/<id>/index.html` and `brief.md` locally for full details.

## Verifying a run

```sh
npm run verify-log -- public-night-02
npm run verify-log -- <id>
```

Replace `<id>` with the local run ID. The verifier reads merged `events` from `runs/<id>/report.json`. Unattended verification requires at least six hours without resumes, gaps between progress events of at most 15 minutes, a completed file, consistent start and finish counts, zero final errors and no repeated completed steps. `--min-hours N` changes the length check for local evaluation. Recovery mode skips the timing thresholds and checks that a specific step completed before restart, was reused after resuming, and belongs to a file that finished. An unsuccessful verification exits with code 1.

## Pull-the-plug test

1. Use an isolated trusted checkout. Set `publish` to `false` for a local drill and use an unused ID. Run `npm run crew -- --config gremlin.config.json --id plug-1`.
2. Wait for Judge to start and a completed `try-0-suite-1` step. While the file is still running, confirm that the PID in `runs/plug-1/running.pid` belongs to the CLI worker. In another terminal run `kill -9 "$(cat runs/plug-1/running.pid)"`. On Windows use `Stop-Process -Id ([int](Get-Content runs/plug-1/running.pid)) -Force`. Target only the dedicated drill worker. Allow any in-flight child to exit.
3. Rerun `npm run crew -- --config gremlin.config.json --id plug-1` unchanged. After the shift finishes run `node scripts/verify-log.mjs plug-1 --recovery`. Look for the resume and reuse entries. An interruption between files may leave no in-file step to reuse. For a reproducible short demonstration, use `npm run recovery` and verify its printed ID with `--recovery`.

## Overnight evidence and Omega Studio

The [filtered full run](runs/public-night-02/report.json) contains all 4,891 timestamped events from the earlier local Tirion and Omega shift, from 20:24:40 UTC on December 18 to 04:24:50 UTC on December 19, 2026. It finished 100 of 104 queued files within the budget policy. Four remained when the budget expired. The verifier measures 8.0 hours, a longest silence of 4.6 minutes, zero repeated completed steps, and zero reuses. There were 23 clean files, 76 rejections, one locally held patch and no file errors. This run predates the new scheduler, exception handling and characterization mode. It had no target SonarQube gate configured.

The original [timestamped excerpt](runs/overnight-evidence.log) covers the first 84 of 104 queued files on [simple-statistics](https://github.com/simple-statistics/simple-statistics/tree/cc130a5adac67d13fe775d98739b6692aaee379a). Gremlin Crew ran on Omega with Tirion from December 18, 2026 at 20:24:40 UTC through December 19 at 03:43:58 UTC in this excerpt. All 4,318 events retain their original timestamps. The export includes public source filenames, workflow stages and outcomes. It omits machine paths, internal identifiers and raw model output.

In the excerpt the agents recorded 648 probe attempts. One distinguished a surviving mutation. Seventeen files were clean, 66 were rejected and one patch passed local verification. On `src/approx_equal.js`, the new test caught the one missed mutation, taking the score from 80% to 100%. The patch stayed local. The [SonarQube Cloud gate](https://sonarcloud.io/dashboard?id=Dinesh-Sharma2004_GremlinCrew) covers Gremlin Crew itself.

[Open Gremlin Crew in Omega Studio](studio/README.md#enhanced-studio) to inspect a separate, reproducible check of that file. Use **Fit all** to see the complete graph. **File inspector** opens per-file source, probe outcomes and tests. The overnight CLI run and the interactive Studio check share their agent definitions and have separate histories.

Select [**Edge cases**](studio/README.md#edge-cases) to compare the expected, original and corrected results for 28 cases. Gremlin Crew passed 10 of 20 checks before the fixes and 20 of 20 afterward. A separate CI event replay improved from 4 of 8 to 8 of 8. The PR gate checks use simulated responses.

## Run with Tirion


Configure Tirion so `tirion --prompt "Reply READY"` succeeds. This app runs it headlessly with tools denied, in a temporary folder. Use a local model for private code or obtain permission to send the selected source, mutation details and review feedback to your configured provider. A Node process with --env-file-if-exists reads your local .env for the crew command. The example requires no .env.

For a reproducible third-party benchmark, clone the [ISC-licensed simple-statistics library](https://github.com/simple-statistics/simple-statistics) locally. Respect its [contribution policy](https://github.com/simple-statistics/simple-statistics/blob/main/CONTRIBUTING.md). Keep all generated changes local or in your own authorized test repository. The publisher refuses the original upstream.

```sh
git clone --depth 80 https://github.com/simple-statistics/simple-statistics.git ../GremlinTarget
git -C ../GremlinTarget checkout cc130a5adac67d13fe775d98739b6692aaee379a
npm run crew -- --target ../GremlinTarget --file src/approx_equal.js --id equality
npm run crew -- --target ../GremlinTarget --id night-one --hours 8 --limit 104 --deep
```

For a queue, omit `--file`. Use a fresh ID for new work and the original command for a resume. A PID lock protects each run. The planner records coverage and issue counts when SonarQube is configured. `GREMLIN_MODEL_LABEL` describes the selected model in the log. It does not select the provider. Set that in Tirion.

## Investigate surviving mutations

In standard mode Author requests one design per eligible file. An output limit triggers a shorter prompt. A validation failure gets one correction with a specific reason and the accepted JSON schema. Model responses cannot choose a path, a command or an executable body.

With `--deep`, each survivor gets a checkpoint. A child process runs a proposed input against the original and a copy with the exact Stryker replacement. Each call has a four-second timeout. Up to five distinct cases that distinguish a survivor proceed to full verification. `--deep --publish` enables the draft workflow on a real target. The fixed example does not support deep mode.

With `--characterize`, Tirion chooses inputs only. A child observes the original result. This option defaults to off. Reports and draft PRs carry the warning “characterization: expected values are the original's current outputs, review for correctness”. Review these tests carefully because they can preserve an existing bug.

## What gets executed


- **Scout** ranks tracked top-level src/*.js and src/*.ts files at a pinned commit. A planning pass uses changes across up to 80 commits, Sonar coverage and unresolved issues. Missing coverage uses 50 for ranking and stays unknown in the report. The per-file Scout uses a fresh local Git checkout on its own `gremlin/` branch and runs the unchanged test suite.
- **Gremlin** runs Stryker's command runner on one file. Mutants are matched by location, operator and full replacement. The report trims long snippets for display only.
- **Author** passes up to six surviving changes and a source excerpt to Tirion. It designs argument lists and expected results as JSON. The compiler and isolated probes use the same rule. A finite fractional scalar result can differ from its expected value by at most the smaller of 1e-12 and 1e-10 times the expected magnitude. Integer expectations, zero, arrays, objects and observed argument mutations retain strict comparisons. Model output cannot select file paths, run shell commands or supply an executable test body.
- **Judge** checks the staged diff, runs the entire supported suite three times, reruns Stryker and checks the diff again. A passing patch increases the fraction of mutants killed, loses no existing kills, and catches at least one survivor on identical mutation sets. Timeouts, mismatches, extra files or a missing gate never count as success. An unchanged score is reported for human review. Equivalence is not inferred from a failed attempt.
- **Reporter** records a per-file receipt and the CLI assembles the interactive report, run log, JSON and Markdown handover. Click a file to see the mutation and test. Held and rejected attempts appear under Gremlin’s confession.

Omega dispatches the five roles. Scout, Gremlin, Judge and Reporter are deterministic. Author calls Tirion in live mode. Role handoffs reference atomic JSON artifacts. A completed step such as `file@revision:try-0-suite-2` is reused only after its result reaches disk.

### Reviewing a candidate

The CLI takes an exclusive lock per target checkout in the shared runs directory. A crashed worker's lock can be reclaimed after its process exits. Other machines and independent runs directories do not share this lock.

The crew checks simple JSDoc parameter types before accepting generated inputs. It skips required callbacks and omits optional trailing callbacks that can use defaults. It rejects empty or inconclusive mutation baselines and gains limited to string literals. These are conservative filters. Review the expected behavior separately, especially approximate results, errors and random data. See the [mutation investigation and fork demonstration](EVIDENCE.md#december-20-benchmark-investigation).

## Target boundaries


Use only a **trusted** repository in a disposable environment. Git isolation protects the original working tree. The checkout provides no OS sandbox. Tests and their imports run with your user permissions. Use an isolated runner without production secrets. Test subprocesses receive a restricted set of system variables. The runner fetches only the chosen commit into each work folder and never installs target-specific package scripts.

Targets should expose synchronous default-export functions with JSON arguments and return values, a flat ESM src directory, and tests runnable via `node --test --experimental-test-isolation=none "test/*.test.js"`. TypeScript must run under Node's native type stripping. Only the benchmark's random-js runtime dependency is preinstalled alongside the crew. Additional dependencies must already resolve in the isolated checkout. Browser components, complex classes, async APIs and non-JSON values may need another adapter. For synchronous errors, Author can propose an input with a `throws` object. A child process records the original error name and message. The assertion uses those observed strings. A mutant must return normally or throw a different name or message to distinguish the case. For a documented void function that mutates an input array, the assertion observes the first argument after the call.

## Optional GitHub and SonarQube Cloud


1. Connect the crew repo and your **own** target to [SonarQube Cloud](https://sonarcloud.io). Set the crew repository's Actions variables SONAR_ORGANIZATION and SONAR_PROJECT_KEY, and secret SONAR_TOKEN. The included workflow runs tests and recovery, uploads coverage, waits on the gate and fails if configuration is missing. Disable duplicate automatic analysis. Require the gate in branch protection.
2. The runtime reads the **target** project key and optional Sonar token from .env. Scout verifies the latest analysis matches the target Git revision before reading metrics, then confirms the analysis stayed unchanged. Use a separate project for the benchmark. Never point the target at GremlinCrew’s own project. With no key Scout uses Git history and local results. Configure PR analysis and SonarCloud GitHub checks on your target, including draft PRs. A draft with no check stays held.
3. For publication to your own authorized repo, also set GREMLIN_REPO, GREMLIN_BASE, GITHUB_TOKEN and SONAR_TOKEN. The token needs contents and pull request write access and checks read access. Use `--no-publish` for local evaluation with the supplied config. The general publisher leaves merging to the team. Only the dedicated overnight command has a fork-specific merge mode.
4. The publisher requires the current remote base commit, checks for an existing branch and PR, writes only the generated test, verifies the remote tree, and opens a draft. It checks the SonarCloud GitHub check on the exact head together with the SonarQube Cloud PR quality gate. Failed analysis goes back to Tirion for up to two revisions. Pending or unverifiable results remain held. The default 24 polls span about six minutes. At closeout the crew rechecks held drafts against the reviewed tree and current head. For an already non-draft PR with no Sonar app check, a read-only check compares the Sonar project, PR URL, source and target branches, exact head and gate across two reads. This cannot promote a draft. A conflicting or incomplete check stays pending.

Keep raw runs private. They contain copies of source files and Git data. Export only reviewed reports and redacted logs. See [BUILD.md](BUILD.md) for the implementation record and [DEMO.md](DEMO.md) for the recording plan.

## Limits

- The tolerance comparison in `approx_equal.js` receives a focused boundary hint. This example does not measure unaided generalization. The model may still propose invalid or indistinguishable tests.
- The hour budget controls when more work can start. A running check can finish later. A short queue can finish early. Preserve the real timestamps. Use an uninterrupted shift for the overnight claim and a separate drill for recovery.
- A kill before a result reaches disk can repeat a model call or lose an in-flight Stryker pass. Stryker can reuse partial progress only after it saves an incremental report. A crash between webhook delivery and the local marker can result in a duplicate delivery.
- Three suite passes reduce the chance of flaky results. The mutation score is the percentage of all listed mutants killed. Any inconclusive result blocks promotion. Simulated checks demonstrate the feedback path. [Fork PR #1](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/1) is a separate, manually supervised demonstration.

## Development tools

[Tirion Build](https://www.tirioncode.com/) with local Qwen3.5-2B planned the workflow and drafted Scout, mutation parsing, Judge and test compilation. Tirion with OpenAI produced Studio controls, an inspector, and drafts for the shift CLI, retry logic, remote gates, scheduler, notification, log verification and test design in this change set. OpenAI’s standalone coding assistant supplied prompts, wrote substantial integration and support code, adapted the earlier RelayProof report, reviewed generated code and ran verification separately. See [BUILD.md](BUILD.md) for the build record and [EVIDENCE.md](EVIDENCE.md) for the earlier review.
