# Building Gremlin Crew

The [Night Shift challenge](https://www.wemakedevs.org/hackathons/nightshift) motivated the test-debt workflow. The implementation follows Omega's [checkpoint example 39](https://github.com/future-agi/omega/tree/main/examples/cookbook/39-crash-safe-workflow), [scheduled example 41](https://github.com/future-agi/omega/tree/main/examples/cookbook/41-nightly-scheduled-agent) and [CLI worker example 52](https://github.com/future-agi/omega/tree/main/examples/cookbook/52-supervise-cli-subagents). The host invokes a local scheduling check every ten minutes. The program processes a finite queue.

## Build provenance

Sonar Tirion CLI 0.5.0.983 ran against local Qwen3.5-2B in llama.cpp. The build began with the supplied planning prompt. Headless Build sessions then produced source drafts. OpenAI’s standalone coding assistant prepared focused specifications, corrected the drafts, and authored substantial parts of the implementation, including the execution layer, retry orchestration, GitHub and SonarQube adapters, test suite, and report. An earlier project, RelayProof, provided the starting layout, journal, CLI bridge and CI template. The mutation-testing workflow is separate. Use this disclosure and show the actual sessions when explaining how the code was written.

Local Tirion references for the development machine include the following.

| Session | Work |
| --- | --- |
| sess_8373ddbeac45c247 | Implementation plan |
| sess_32f76ec0f8eb0e79 | Scout draft |
| sess_7557c9b72a3576ab | Five-agent Omega workflow |
| sess_5f20077bf3ac1e8d | Judge draft |
| sess_b1819b0a884480ec | Test source compiler draft |
| sess_b7e33c33d8a3d674 | Sonar adapter attempt, truncated |
| sess_97ef3610380fbd1e | Reporter attempt, timed out |
| sess_afeec89eb7e72d30 | Response budget retry draft, reviewed and completed with the separate OpenAI assistant |

Use `tirion sessions show SESSION_ID` under the original local profile. Review exports before sharing. These local references cannot prove eligibility or replace a recorded demo.

## Decisions and failures

- The initial plan suggested a web framework. A Node CLI and standalone HTML file keep the handover readable without a server.
- The first model draft of the judge could accept a clean diff with no improvement. Tests now require a strict increase on identical mutation sets with no lost kills.
- Stryker 10's JSON reports use one-based source coordinates. The first run of the statistics library also needed TypeScript installed to read its tsconfig.
- A small model can return nested or unparseable test data. The runtime accepts only literal cases. The design prompt uses positional values and includes a focused boundary hint for relative-error comparisons. Assess these results separately from an unaided generalization to other source files.
- Failed generation, missing gates, and rejected changes are separate outcomes. A hardware interruption between receipt writes can repeat the active step. See [Stryker's incremental mode](https://stryker-mutator.io/docs/stryker-js/incremental/) for partial progress behavior.
- A 104-file local trial ended after 2h 00m 38s. Fourteen Tirion responses exhausted the output budget and Stryker omitted two files with zero mutants from its JSON file map. The retry path now uses a compact single-mutation prompt. The separate OpenAI assistant added targeted probes, a check against Stryker's instrumentation and dry-run logs, and regression tests. Only measured time from a fresh run is usable as uninterrupted evidence.
- Each target uses an isolated Git checkout. The [overnight excerpt](runs/overnight-evidence.log) records more than seven hours of the local Omega workflow. The benchmark patch stayed local. GitHub Actions checks the Gremlin Crew repository on each push to main.
- The separate OpenAI assistant added the [Studio entry](omega.workflow.mjs) after the overnight shift started. It uses the same five roles for a separate single-file run. The overnight excerpt comes from the CLI.

## Studio file inspection

Tirion Build with an OpenAI ChatGPT profile (GPT-6.3 Astra) wrote the native controls and auto-fit behavior in studio/view/native.js and the file inspector and styles in studio/view/inspector.js and inspector.css. The corresponding local sessions are sess_e3d38f19362a2a11 and sess_0ceaca878491ba74. The first full inspector generation exceeded the requested output budget. The successful retry used a larger budget.

OpenAI’s standalone coding assistant specified the interface, integrated the generated code, wrote the launcher, report projection, local import and export, Studio receipt rendering, layout adjustments and regression tests, and verified the result in a browser. These changes follow the earlier overnight excerpt. The OpenAI Studio check, local overnight CLI run and fixed recovery fixture are separate evidence.

## Edge case comparison

Tirion Build with OpenAI wrote the proposal decoder and check aggregation fixes in `sess_7cba64ea6b4b85d5`, the illustrative CI job replay in `sess_ab3bca1559fc2586` and the comparison screen in `sess_7abbfb9bbc04da74`. The separate OpenAI assistant wrote the cases, Omega replay harness and tests, integrated the comparison screen, and adapted the [layout](studio/README.md#layout) using Unslop.

The [saved replay](studio/scenarios.json) compares 20 project cases with commit `fdadc10` and eight illustrative CI cases with a deliberately order-sensitive implementation. Fourteen mismatches became passes and all fourteen controls stayed correct. The gate tests use simulated evidence. The replay does not establish a live SonarQube decision on a target pull request.

## Automatic shifts and live SonarQube review

Tirion Build with OpenAI drafted the automatic shift selector and the survivor ranking in session `sess_acc456b1ca18190d`. It wrote the Omega review provider in `sess_fc53cc250cd8ee9d`. The separate OpenAI assistant integrated the CLI, corrected event and handoff field names, reused the existing durable writes, added the SonarQube reader and narrow repair policy, and built the progress display and tests.

In the [separate live review](EVIDENCE.md), Omega called Tirion to propose the parser edit for S8786. The separate OpenAI assistant applied the checked line locally. A second Omega job called Tirion to design the probability endpoint tests on the public benchmark. The previously recorded long run predates these changes.

## Change set 2

Tirion Build used an OpenAI provider for the shift CLI and configuration tests, recovery and gate handling, the scheduler, reporting, verification, observation and input validation. One generation exceeded its output limit. A subsequent request returned the validation module and tests. The separate OpenAI assistant split the generated work into changes, reviewed and integrated the code, added tests, produced the documentation and ran the checks.

The [filtered event stream](runs/public-night-02/report.json) preserves the 4,891 original timestamps, stage names and public outcomes from the earlier local shift. File names were checked against the pinned public Git tree. The verifier returned the same duration, longest gap, repeat and reuse counts on both copies. Use `npm run verify-log -- public-night-02` to reproduce the check. This shift predates change set 2. The recovery fixture and simulated PR feedback tests are separate runs.

## Reliability fixes
Tirion Build used the ChatGPT profile with GPT-6 Sol for the evidence verifier (session sess_30a4cb33fe6e68ef), provider error classification (sess_78be2ef6d26772c2) and numeric comparison rules (sess_a7c553352f17041b). The standalone assistant reviewed and revised those drafts, integrated them into probes, generated tests and shift handling, and added regression tests, scheduler expiration handling and target revision checks. The public overnight evidence predates these changes.

## Reviewing the December 20 shift

Tirion Build with the OpenAI provider drafted the parameter checks in sessions sess_9355ebfc7f9a6348 and sess_c498a9dd4468f856, the exclusive checkout lock in sess_0ef6e1776f2499da and the numeric regression tests in sess_3ccb597380931b43. The independent assistant integrated the drafts, simplified annotation parsing, added process and failure tests, and reviewed the generated cases against the documented input types. This shift started on ae1b12a before those changes. The new checks apply on subsequent launches.

For [the test-only pull request](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/1), the running Omega job supplied the two endpoint cases through Tirion. Tirion Build refined their test descriptions in sess_850649dd5d9826f0 and added valid values just inside the boundaries in sess_5be558d980d8df91. Publication was a supervised demonstration. The assistant verified the patch separately and marked the draft ready at the owner's request to trigger analysis. This manual action is independent of the automatic gate decision.

SonarQube Cloud reported S8786 on line 4 of src/contract.mjs at d88d024 even though the gate passed. Tirion Build session sess_211e3a7d5e83ffb4 replaced the ambiguous function declaration match with a character scan. The independent assistant split out the scanner, deferred the closing parenthesis lookup and tested anonymous, incomplete and long declarations.

GitHub's actual SonarQube check on d88d024 used app ID 12526, owner SonarSource and slug sonarqubecloud. The previous check expected only the older slug sonarcloud. Tirion Build session sess_bf3c72c10c5f13b7 wrote the new identity check. The independent assistant updated fixtures and added negative controls for the wrong app, stale commit, missing identity and unrelated workflow names.

Manual review found a numeric string in the gamma proposal. Comments and a local cutoff constant separated the parameter documentation from the function. Tirion Build session sess_9823f8d7744f4a01 drafted recognition of those gaps and documented function returns. The independent assistant restricted intervening constants to uppercase integer literals and added negative tests against unrelated declarations.

Tirion Build session sess_649c31d8b8daf9d8 drafted the pinned benchmark scanner workflow. The independent assistant verified the target and the official action revisions, supplied the public project key, ran the authorized GitHub Actions job, and compared the PR's SonarQube analysis SHA to the tested commit. See [the gate evidence](EVIDENCE.md#test-only-pull-request).

## Automatic follow-up

Tirion Build with OpenAI drafted the isolated replay in sess_1f49818bd1f3aeec, triage rules in sess_157f62e4f61862cf, retry states in sess_2797bdae7601e91d, local supervisor in sess_b09c49163c182b1f and queue view in sess_132a17e8cff72ff0. It drafted direct Sonar analysis matching in sess_becbce26c0ea316d and count validation in sess_145c94a85aa45629.

The independent assistant integrated these components with the Omega workflow, revised parsing and recovery rules, added the feedback loop and tests, and checked the real benchmark PR in read-only mode. The initial 104-file run predates this follow-up. Follow-up results remain separate from the original shift duration and counts.

Tirion Build session sess_6f3b79a5f4df52e1 drafted a correction for invalid object responses and unsafe integer proposals. The integration uses only the exported function's own documented return type. The [first CI run](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50625762691) caught ambiguous regex precedence and a global NaN reference. Tirion Build session sess_868de46e846059c7 supplied both line fixes from those SonarQube findings.

## Reliability repairs

Tirion Build with OpenAI drafted the location checks and transformation rules in sess_71e6bdf752b5fa81 and the repair workflow in sess_0f59ed2e528b25ac. The independent assistant corrected offsets, generalized the guards, integrated real Omega checkpointing and added verification, coverage, read-only PR matching and regression tests. Tirion reviewed the candidate files during the benchmark run. The [benchmark record](EVIDENCE.md#reliability-repair-on-the-fork) distinguishes the automatic work from publication and merge decisions.

## One approval for an overnight run

Tirion Build with OpenAI drafted the scoped approval in `sess_853c80e1d45d4644`, merge policy in `sess_af29380f6516df5f`, morning report in `sess_5fff76f8facc8581` and policy tests in `sess_f8467a63542c0445`. The independent assistant integrated and revised these drafts, implemented the supervisor, repository and scanner adapters, conflict handling and additional tests. Omega ran the actual per-file workflow. Tirion generated and independently reviewed the test inputs. The owner authorized a single new merge on the benchmark fork at the start. The local worker started first, then the tested supervisor joined the same shift.

The [live fork PR](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/3) exercised automated publication, draft promotion and merge. The [hosted PR workflow](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50633386693) tested the candidate and scanned it in separate jobs. There was no conflict on this PR. The conflicting edits, changed base, stale checks and duplicate merge scenarios were tested with local Git fixtures and simulated API responses.

The [first supervisor scan](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50634261655) reported a Git lookup issue and three paths originating from the worker CLI. Tirion Build session `sess_23d8a9e37db86044` drafted the fixes. The integration reuses the machine Git lookup, limits the credential helper environment and resolves work paths from an approved local directory.
