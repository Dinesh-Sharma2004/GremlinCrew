# What the night shift actually did

Gremlin Crew looks for places where a test suite stays green after a meaningful code change. It proposes a regression test and holds it for review. A surviving mutation is evidence of a possible gap in the tests. It does not by itself establish a production bug.

## Four things to verify

| Question | Evidence | What still needs checking |
| --- | --- | --- |
| Did Tirion and SonarQube change the code? | [Build sessions](BUILD.md), [resolved issues](https://sonarcloud.io/project/issues?id=Dinesh-Sharma2004_GremlinCrew&resolved=true) and [integration assertion fix](https://github.com/Dinesh-Sharma2004/GremlinCrew/commit/fdadc10bd0b57ea97470fde2f95b66ce0210f3c6). On commit 754581a the quality gate passed with 90.3% new-code coverage. | Use the latest [main gate](https://sonarcloud.io/dashboard?id=Dinesh-Sharma2004_GremlinCrew) and its analyzed commit when judging. |
| Can Omega run unattended and resume? | The [uninterrupted eight-hour log](runs/public-night-02/report.json) includes 100 completed files and 4 remaining. The [recovery drill](scripts/recovery.mjs) kills a separate worker during Judge and checks that completed work ran once. | The interrupted fixture and overnight run are separate. See the [recording guide](DEMO.md) for timings. |
| Do the tools work together? | Omega used Tirion for a [SonarQube repair](runs/verification-evidence.log). The generated [logit test PR](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/1) passed a [pinned SonarQube scan](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50607114282). | The scan was supervised. The GitHub app did not post an analysis check on the fork, so automatic promotion stayed blocked. |
| Would a team run it? | A live checkout lock blocks a duplicate. The report separates rejected, unsupported, clean and locally verified results. | The [manual review](REVIEW.md) explains which held cases have a useful independent expectation. |

## Real SonarQube finding on the tool

[GitHub CI](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50449274113) passed on [754581a](https://github.com/Dinesh-Sharma2004/GremlinCrew/commit/754581a39a4456659af09761e9de1c7c13f1198a). A passing gate still allowed [S8786 in the proposal decoder](https://sonarcloud.io/project/issues?id=Dinesh-Sharma2004_GremlinCrew&open=AaKMyfWcmly3cZBwv4Uq). The closing-fence expression tried matching leading whitespace repeatedly. Tirion removed that redundant match because the following trim already handles it.

Run `npm run sonar:review` to check the public GremlinCrew project against the checked-out commit. Scout checks the analysis revision and reads the first 100 unresolved issues. Gremlin selects at most one supported redundant whitespace match before a literal suffix and a final trim. Author requests an edit from Tirion. Judge allows only that narrow change and checks syntax and trim examples. Reporter saves a local candidate for review. No edit is applied to the repository by this command. Existing reports are reused for that revision. A different commit or no matching finding can produce a different outcome. The [parser tests](tests/night.test.mjs) cover fenced JSON and long whitespace.

## Real benchmark pilot

The earlier [overnight excerpt](runs/overnight-evidence.log) records zero gains for [the Bernoulli distribution function](https://github.com/simple-statistics/simple-statistics/blob/cc130a5adac67d13fe775d98739b6692aaee379a/src/bernoulli_distribution.js#L18-L27). During a separate no-input pilot, Scout ranked this file first using the prior completed local shift. Two strict comparisons had survived changes to inclusive comparisons.

| Input | Expected distribution | Why this test matters |
| --- | --- | --- |
| 0 | [1, 0] | Rejecting zero excludes a valid probability. |
| 1 | [0, 1] | Rejecting one excludes the other valid endpoint. |

Tirion proposed both cases. Their isolated probes distinguished the changed functions. The original full suite passed three times after adding the tests. Stryker caught **13 of 14 mutations**, up from **11 of 14**. The remaining mutation clears an error message. Two attempts threw on the unchanged input, so both were rejected. The patch was held because the benchmark had no PR gate. The [filtered follow-up log](runs/verification-evidence.log) separates the Sonar review, pilot and crash fixture. This 147-second pilot used OpenAI through Tirion. The earlier long shift used a local model. The selection policy also changed, so this is not a controlled comparison of model providers.

## How to reproduce the evaluation

1. Use the [setup instructions](README.md#run-with-tirion) and run `npm run night` once. No JSON, filenames or run ID are required. Leave it unattended. The budget is a ceiling, so measure actual time from the log.
2. Check the printed report and inspect rejected files as well as held tests. Inspect `plan.json` locally for the file selection rationale. A fresh checkout starts with Git history and any configured Sonar metrics. A later run can use prior receipts for the same target and revision.
3. Run `npm run recovery` on the disposable example. A pass requires one baseline, one proposal, three suite passes, one retest, and one final receipt. An interrupted, unsaved operation may have to run again.
4. Use `npm run coverage` for the full local suite. Verify the GitHub commit, analysis revision and SonarQube gate together. Keep credentials, private report files and raw session traces out of the demo.

## December 20 precision retest

In a separate [local Omega run](runs/verification-evidence.log) on the pinned benchmark, Tirion Build proposed two accepted cases for `src/gamma.js`. The negative half input exercised the reflection formula. Its reference value differed from the implementation by about 5.53e-13. Strict equality rejected the case in the earlier pilot. The bounded comparison accepted that difference and caught two mutations on line 56. An extreme negative input caught another change on line 36. This second test depends on floating-point underflow and deserves review for portability.

The 382 tests passed in each of three runs. Stryker detected 58 of 62 mutations, up from 55, with no lost detections. The generated patch stayed local. This focused run lasted about six minutes and did not use a target SonarQube gate. Use the separate overnight evidence to assess duration.

## December 20 benchmark investigation

The pinned simple-statistics revision was cc130a5adac67d13fe775d98739b6692aaee379a. The [benchmark project](https://sonarcloud.io/dashboard?id=Dinesh-Sharma2004_simple-statistics) supplied 31 issues and no coverage measurements. Scout prioritized three files containing 17 of those findings. A finding identifies a place to investigate. It does not establish that a mutation is a real defect.

### Why the first three files were inconclusive

In a disposable checkout we applied each of the 28 timed-out Stryker replacements separately, checked the original tests and restored the source. A five-second full-suite replay produced 26 timeouts and two abnormal exits. A second replay limited each case to its matching test file, 3.5 seconds and a 192 MB JavaScript heap. The original and restored suites passed.

| File | Focused failures | Timed out | Heap limit | What to inspect |
| --- | ---: | ---: | ---: | --- |
| gammaln.js | 5 | 1 | 0 | Reversing the loop increment on line 40 prevents progress. The focused suite caught changes to coefficients or arithmetic on lines 3, 4, 35, 44 and 47. |
| permutation_test.js | 0 | 4 | 0 | Reversing increments on lines 63, 81, 87 and 94 moves away from each loop's stopping condition. |
| quickselect.js | 4 | 12 | 2 | Partition updates and pivot comparisons can prevent progress. The variants on lines 50 and 52 exhausted the heap. |

All three baselines remain inconclusive. No focused failure, timeout or memory limit earned full-suite mutation credit. Future reports identify the affected lines and statuses. Run potentially nonterminating mutants only with resource limits in a disposable environment.

### Test-only pull request

The existing logit tests exercised a negative input and a midpoint. They missed the exact endpoints of the open interval (0, 1). Omega and Tirion proposed p = 0 and p = 1, which must throw. A follow-up Tirion Build session added two valid values just inside the endpoints, where results must be finite with opposite signs. The isolated [PR commit](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/1/commits/9fefda215ddf08b822e1af2b49b8e579998cf573) changed one test file. Each of three runs passed 383 tests. Stryker detected 14 of 14 mutations, up from 10. Two changed comparison operators, one disabled the upper guard and one removed the error message.

The owner authorized marking [the test PR](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/1) ready manually to request analysis. Automatic analysis never produced a PR result. After it was disabled on the fork, a [one-time GitHub Actions run](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50607114282) checked the head SHA, base, Git tree and changed path before invoking the official scanner. It used only the approved target revision. The scanner did not run the target's scripts.

[SonarQube Cloud reported OK](https://sonarcloud.io/summary/new_code?id=Dinesh-Sharma2004_simple-statistics&pullRequest=1) on 9fefda215ddf08b822e1af2b49b8e579998cf573, with zero bugs, vulnerabilities or code smells. Check the [PR analysis record](https://sonarcloud.io/api/project_pull_requests/list?project=Dinesh-Sharma2004_simple-statistics) for the exact commit. The change contains only tests. There was no PR coverage condition. The mutation and suite results came from local verification.

The GitHub app did not post a matching check on the fork. Gremlin Crew therefore withheld automatic approval. [GremlinCrew PR #1](https://github.com/Dinesh-Sharma2004/GremlinCrew/pull/1) is the workflow merged by the owner. It does not merge the generated tests into the benchmark. The workflow only triggers on its dedicated verification branch and pins that specific test commit. Future pull requests on the fork require their own analysis configuration.

### Separate recovery recording

During the recorded dispatch fixture on December 20 at 08:09 UTC, the recovery script terminated its own worker after the third suite pass. Omega resumed at Judge, reused the staging step and all three suite passes, ran the mutation retest and produced one receipt. The verifier counted four reuses and zero repeated completed steps. This fixture used a fixed case. The [eight-hour unattended evidence](runs/public-night-02/report.json) is a separate shift on December 18 and 19.

## Reliability repair on the fork

On December 20, the benchmark at cc130a5 had a C reliability rating and 31 open reliability issues. The first review held two test files because the abbreviated comparison omitted repeated lines. A second review used complete before-and-after files and reused the other six approvals. The resulting patch changed three production and five test files. The original 380 tests passed. Registering seven existing assertions raised the count to 387, all passing on three runs. A separate comparison checked 10,000 log-gamma values, 52 quickselect cases and 24 seeded permutation cases against the original.

[PR #2](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/2) initially had [no imported coverage](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50628487487). A [second scan](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50628737295) measured the same PR head with real LCOV. The default Node reporter skipped a production file named permutation_test.js. Explicit source inclusion with c8 covered all three changed modules. Publication, scan setup and the final merge were supervised. The crew did not authorize its own merge.

The [merge commit](https://github.com/Dinesh-Sharma2004/simple-statistics/commit/dc1bbde4fc3acbcd3782781c3104368c960edbe4) had the tested tree. [GitHub-hosted verification](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50629871967) ran both TypeScript configurations, executed the typed examples, ran Biome and passed all 387 tests. A separate job scanned that merged revision. [Overall SonarQube reliability](https://sonarcloud.io/summary/overall?id=Dinesh-Sharma2004_simple-statistics&branch=main) reached A with zero open reliability findings. The quality gate passed.

## Automatic follow-up of the 104-file shift

The separate follow-up recorded 72 Omega workflow completions and 703 completed steps without a repeated completed step. Of 166 isolated timeout replays, 135 timed out again, 30 remained inconclusive and one failed tests. All 49 disposable source trees were restored. Those partial results did not upgrade the mutation scores.

The final queue had 23 complete files, seven awaiting human review, three locally verified test repairs and 71 blocked files. The new tests checked gamma at negative one half and the horizontal lines in unweighted and weighted regression. Each passed 381 tests three times. A prior reservoir-sampling candidate used a fractional count and was excluded on revalidation. The next supervisor tick was idle.

## One approved merge on the benchmark fork

On December 20, the Omega worker selected `src/jenks.js` at `dc1bbde`. Its existing tests detected 6 of 10 mutations. Tirion proposed two unsorted-input cases. With two classes, splitting 1, 2, 3 from 100 minimizes within-class variance. The returned breaks are 1, 100 and 100. With one class, the breaks for 3, 1 and 2 are the minimum and maximum, 1 and 3. These cases expose a removed sort or a broken comparator.

The suite passed three times, and Stryker detected 9 of 10 mutations with no previous detections lost. A separate Tirion review approved the cases. A fresh local checkout passed 387 tests before the patch and 389 after formatting it. [PR #3](https://github.com/Dinesh-Sharma2004/simple-statistics/pull/3) changed only the generated test. The supervisor checked the [hosted tests and PR scan](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50633386693), promoted the draft, refreshed checks and compared the GitHub merge preview with the tested Git tree. It merged the PR and verified the same tree at [851d4d7](https://github.com/Dinesh-Sharma2004/simple-statistics/commit/851d4d79f523346329b639866abccab3d1dfad6a). The [main workflow](https://github.com/Dinesh-Sharma2004/GremlinCrew/actions/runs/50633673543) and matching SonarQube quality gate passed. Overall reliability remained A with zero open reliability issues.

The owner approved one merge before the run. No further approval was needed for this PR. The original worker kept testing the pinned revision. The merge evidence covers one candidate and does not establish that the full queue finished.
