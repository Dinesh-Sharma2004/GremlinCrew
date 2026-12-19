# Gremlin Crew

**Did the new test catch a bug the old suite missed?**

Gremlin Crew asks [Tirion](https://www.sonarsource.com/) for a concrete test against a surviving [Stryker](https://stryker-mutator.io/docs/stryker-js/introduction/) mutation. Five roles run on [Future AGI Omega](https://github.com/future-agi/omega). The morning brief records the original expression, the mutation, the proposed test and the evidence for or against sending it for review.

## Start once and leave it running

After [setting up Tirion and the trusted benchmark](#run-with-tirion), run **`npm run night`**. No prompt, file choice or run ID is required. Omega coordinates the agents while Gremlin Crew selects the work, verifies proposed tests and writes a morning report. [See the measured outcomes, limitations and judging guide](EVIDENCE.md).

The default target is the pinned public checkout in `../GremlinTarget`. The first queue ranks files by churn and any configured SonarQube coverage and issues. Later queues also prioritize unresolved boundaries from completed runs at the same revision. Inconclusive mutation baselines skip model calls. A single-file pilot uses `npm run pilot` and independently runs the highest-ranked file. Only use trusted checkouts because their tests execute locally.

Run `npm run night` again after interruption. The launcher detects an active shift for this checkout and avoids a duplicate. It resumes a matching unfinished automatic plan even across midnight and skips a completed automatic plan for the same UTC day and settings. A finished budget-limited queue stays finished. The printed path points to the report. A system scheduler can call the same command nightly from the project root. No recurring task is installed by default.

The automatic commands keep patches local. The [optional publisher](src/remote.mjs) has separate permissions and requires independent gate evidence to request review. Gremlin Crew never merges code.

## Overnight evidence and Omega Studio

The [timestamped log](runs/overnight-evidence.log) covers the first 84 of 104 queued files on [simple-statistics](https://github.com/simple-statistics/simple-statistics/tree/cc130a5adac67d13fe775d98739b6692aaee379a). Gremlin Crew ran on Omega with Tirion from December 18, 2026 at 20:24:40 UTC through December 19 at 03:43:58 UTC in this excerpt. All 4,318 events retain their original timestamps. The export includes public source filenames, workflow stages and outcomes. It omits machine paths, internal identifiers and raw model output.

The agents recorded 648 probe attempts. One distinguished a surviving mutation. Seventeen files were clean, 66 were rejected and one patch passed local verification. On `src/approx_equal.js`, the new test caught the one missed mutation, taking the score from 80% to 100%. The patch stayed local. The [SonarQube Cloud gate](https://sonarcloud.io/dashboard?id=Dinesh-Sharma2004_GremlinCrew) covers Gremlin Crew itself.

[Open Gremlin Crew in Omega Studio](studio/README.md#enhanced-studio) to inspect a separate, reproducible check of that file. Use **Fit all** to see the complete graph. **File inspector** opens per-file source, probe outcomes and tests. The overnight CLI run and the interactive Studio check share their agent definitions and have separate histories.

Select [**Edge cases**](studio/README.md#edge-cases) to compare the expected, original and corrected results for 28 cases. Gremlin Crew passed 10 of 20 checks before the fixes and 20 of 20 afterward. A separate CI event replay improved from 4 of 8 to 8 of 8. The PR gate checks use simulated responses.

## Quick start

Use Git and Node.js 22.18 or later. The local development machine used Node 26.13. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm test
npm run demo -- --id first
npm run recovery
```

Open `runs/first/index.html`. It is self-contained. The dispatch example uses a fixed boundary case so it works without a model, network or account. Both test passes and mutation runs use real Node and Stryker. A local pass is marked **Held** until a draft has matching independent gate evidence.

`npm run recovery` stops its own example worker in Judge after the three test runs and before the second mutation pass. A new process resumes the checkpoint. Assertions verify exactly one baseline, one design and one retest. `node scripts/feedback-drill.mjs` exercises the two-retry cap with real Stryker, fixed examples and a simulated failing gate. Neither drill creates a remote branch.

## Run with Tirion

Configure Tirion so `tirion --prompt "Reply READY"` succeeds. This app runs it headlessly with tools denied, in a temporary folder. Use a local model for private code or obtain permission to send the selected source, mutation details and review feedback to your configured provider. A Node process with --env-file-if-exists reads your local .env for the crew command. The example requires no .env.

For a reproducible third-party benchmark, clone the [ISC-licensed simple-statistics library](https://github.com/simple-statistics/simple-statistics) locally. Respect its [contribution policy](https://github.com/simple-statistics/simple-statistics/blob/main/CONTRIBUTING.md). Keep all generated changes local or in your own authorized test repository. The publisher refuses the original upstream.

```sh
git clone --depth 80 https://github.com/simple-statistics/simple-statistics.git ../GremlinTarget
git -C ../GremlinTarget checkout cc130a5adac67d13fe775d98739b6692aaee379a
npm run crew -- --target ../GremlinTarget --file src/approx_equal.js --id equality
npm run crew -- --target ../GremlinTarget --id night-one --hours 8 --limit 104 --deep
```

The single-file example checks the exact tolerance boundary. Author uses a targeted numeric hint for this comparison. The model picks the example values and expected result. General cases can be rejected if the model returns invalid output or fails to distinguish a mutation. The queue command ranks all eligible files. The optional `--deep` flag enables per-survivor checks for local targets. The hour setting is a maximum budget for starting more work. A file in progress can finish later. When work runs out, the program exits. No idle padding, generated timestamps or guaranteed six-hour claim. Schedule a single invocation with your OS scheduler if desired. Preserve the original log and review its start, end, interruptions and any failures before using it as evidence.

For manual `npm run crew` jobs, use a new ID per new shift. Reissue an unchanged command with its original ID to resume. A PID lock prevents concurrent use. Target HEAD, folder, options and Sonar project must still match. Use a separate uninterrupted run for the six-hour challenge.

## Investigate surviving mutations

The standard mode requests one test design per eligible file. If Tirion runs out of output tokens, it gets one shorter prompt focused on one mutation. A second overflow rejects the proposal. Provider outages, missing results and process errors still fail the run. An empty Stryker file map is accepted only if the configured file matches and Stryker reports one selected file, zero mutants and a successful dry run.

With `--deep`, each survivor of a supported function gets its own request and a separate checkpoint. A failed candidate can get one revision with feedback. A child process runs the proposed input against the original function and a copy with that exact Stryker replacement. Each call has a four-second timeout. For a documented void function that mutates its input array, the test observes the first argument after the call. Classes and data exports are skipped with a reason.

Only cases that pass on the original and distinguish the mutant are eligible. The crew selects up to five distinct cases per file for full verification. The report shows each isolated outcome separately. Any inconclusive baseline, including a timeout, blocks that file even if a probe found a difference. The live log records `probe_result` events. The budget is checked between probes and files. A running check may finish later. Deep mode cannot publish or run the fixed demo.

## What gets executed

- **Scout** ranks tracked top-level src/*.js and src/*.ts files at a pinned commit. A planning pass uses changes across up to 80 commits, Sonar coverage and unresolved issues. Missing coverage uses 50 for ranking and stays unknown in the report. The per-file Scout uses a fresh local Git checkout on its own `gremlin/` branch and runs the unchanged test suite.
- **Gremlin** runs Stryker's command runner on one file. Mutants are matched by location, operator and full replacement. The report trims long snippets for display only.
- **Author** passes up to six surviving changes and a source excerpt to Tirion. It designs argument lists and expected results as JSON. A fixed compiler converts these into strict Node assertions. Model output cannot select file paths, run shell commands or supply an executable test body.
- **Judge** checks the staged diff, runs the entire supported suite three times, reruns Stryker and checks the diff again. A passing patch increases the fraction of mutants killed, loses no existing kills, and catches at least one survivor on identical mutation sets. Timeouts, mismatches, extra files or a missing gate never count as success. An unchanged score is reported for human review. Equivalence is not inferred from a failed attempt.
- **Reporter** records a per-file receipt and the CLI assembles the interactive report, run log, JSON and Markdown handover. Click a file to see the mutation and test. Held and rejected attempts appear under Gremlin’s confession.

The model provider inside Omega dispatches five agent steps. Scout, Gremlin, Judge and Reporter are deterministic. Author calls Tirion in live mode. Role handoffs carry references to atomic JSON artifacts. A step such as file@revision:try-0-suite-2 is only reused after its result reaches disk. Failed steps can retry. A process kill before a result was saved can repeat work or a model call. The two Stryker passes use distinct incremental files. Stryker can reuse partial progress only when it has written the incremental report. A hard kill can lose the in-flight pass.

## Target boundaries

Use only a **trusted** repository in a disposable environment. Git isolation protects the original working tree. It is not an OS sandbox. Tests and their imports run with your user permissions. Use an isolated runner without production secrets. Test subprocesses receive a restricted set of system variables. The runner fetches only the chosen commit into each work folder and never installs target-specific package scripts.

Targets should expose synchronous default-export functions with JSON arguments and return values, a flat ESM src directory, and tests runnable via `node --test --experimental-test-isolation=none "test/*.test.js"`. TypeScript must run under Node's native type stripping. Only the benchmark's random-js runtime dependency is preinstalled alongside the crew. Additional dependencies must already resolve in the isolated checkout. Browser components, complex classes, async APIs and non-JSON values may need another adapter. For synchronous errors, Author can propose an input with a `throws` object. A child process records the original error name and message. The assertion uses those observed strings. A mutant must return normally or throw a different name or message to distinguish the case. Three passes reduce the chance of a flaky result without guaranteeing stability. The score shown is the fraction killed across all listed mutants. Any inconclusive outcome blocks promotion.

## Optional GitHub and SonarQube Cloud

1. Connect the crew repo and your **own** target to [SonarQube Cloud](https://sonarcloud.io). Set the crew repository's Actions variables SONAR_ORGANIZATION and SONAR_PROJECT_KEY, and secret SONAR_TOKEN. The included workflow runs tests and recovery, uploads coverage, waits on the gate and fails if configuration is missing. Disable duplicate automatic analysis. Require the gate in branch protection.
2. The runtime reads the **target** project key and optional Sonar token from .env. With no key it ranks by Git history only. Configure PR analysis and SonarCloud GitHub checks on your target, including draft PRs. A draft with no check stays held.
3. For publication to your own authorized repo, also set GREMLIN_REPO, GREMLIN_BASE, GITHUB_TOKEN and SONAR_TOKEN. The token needs contents and pull request write access and checks read access. Add `--publish` to a live command only when you intend to publish. Leave it off for local evaluation. There is no automatic merge.
4. The publisher requires the current remote base commit, checks for an existing branch and PR, writes only the generated test, verifies the remote tree, and opens a draft. It checks the SonarCloud GitHub check on the exact head together with the SonarQube Cloud PR quality gate. Failed analysis goes back to Tirion for up to two revisions. Pending or unverifiable results remain held. A poll window is about six minutes. Inspect timed-out drafts manually. Do not overwrite someone else's work.

Keep raw runs private. They contain copies of source files and Git data. Export only reviewed reports and redacted logs. See [BUILD.md](BUILD.md) for the implementation record and [DEMO.md](DEMO.md) for the recording plan.

## Development tools

Tirion with local Qwen3.5-2B planned the project and drafted the Omega workflow, Scout, mutation parser, Judge and test compiler. OpenAI Codex wrote the prompts, corrected drafts, implemented substantial integration and supporting code, and adapted the earlier RelayProof report. The later Studio controls and file inspector were generated with Tirion using OpenAI. Codex integrated and tested them. See the build record for session references and limitations.
