# Manual review of the December 20 benchmark shift

The shift started on GremlinCrew ae1b12a against simple-statistics cc130a5. Publication was disabled for this shift. The fork demonstration used a separate verified checkout. A held result cleared the original mechanical checks. It still needs review against the function contract.

## Complete queue results

On December 20, the [filtered event log](runs/public-night-03/report.json) recorded 3506 events over 119 minutes. The worker processed all 104 files with 0 worker errors and 0 repeated completed steps. The eight-hour budget was a ceiling. The queue finished early. Use the [separate eight-hour run](runs/public-night-02/report.json) for the six-hour requirement.

| What happened | Files |
| --- | ---: |
| Held for human review | 23 |
| All measured mutations caught | 23 |
| No measurable mutations | 2 |
| Inconclusive baseline | 49 |
| No input distinguished a survivor | 5 |
| Unsupported export | 2 |

The original worker labelled src/epsilon.js and src/max_distribution_cells.js clean despite empty baselines. They are unmeasured. The filtered log retains the original outcomes. New runs reject an empty baseline.

There were 166 timed-out baseline mutations among 2612 total. A timeout does not establish the cause or prove that a test caught the change. The [initial investigation](EVIDENCE.md#why-the-first-three-files-were-inconclusive) replayed every timeout in the first three files. The remaining rows below describe Stryker outcomes only.

Run `node scripts/verify-log.mjs public-night-03 --min-hours 0` to check the completed queue, then `node scripts/verify-log.mjs public-night-02` to verify the earlier uninterrupted shift with the default six-hour requirement.

## Generated patch decisions

Reviewed 23 of 23 held files across 34 proposed cases. Keep 7, revise 10, reject 6. Keep means suitable for human consideration. Revise means rewrite and rerun all checks. Reject means discard this patch as written. None of these decisions authorizes a merge.

The new filters would flag 15 reviewed patches for a required callback, a type mismatch or gains limited to string literals. This is a retrospective check of saved inputs and mutations. It cannot replace a fresh execution. A gain counts a changed expression newly detected by the tests, not a production bug.

| File | Cases | Gains | New filter | Decision | Reason |
| --- | ---: | ---: | --- | --- | --- |
| logit.js | 2 | 4 | None of these | Keep | Both 0 and 1 lie outside the open probability interval. Both must throw. PR #1 adds two nearby valid controls. |
| jenks.js | 2 | 3 | None of these | Keep | A single class over [2,1] and [3,1,2] spans the minimum and maximum of the unsorted data. Both examples are valid. One may suffice after a repeat mutation check. |
| extent_sorted.js | 1 | 1 | String literals only | Revise | The empty input should fail. The only extra detection is a changed error message. Prefer a behavioral boundary unless the wording is contractual. |
| max_sorted.js | 1 | 1 | String literals only | Revise | The empty sorted input correctly throws. The gain only protects the wording of that error. |
| min_sorted.js | 1 | 1 | String literals only | Revise | The empty sorted input correctly throws. The gain only protects the wording of that error. |
| quantile_sorted.js | 5 | 6 | Input type | Reject | Empty data and negative probability are valid error controls. The other cases include null and strings posing as infinities in numeric arrays. Drop them and rerun the two controls. |
| wilcoxon_rank_sum.js | 1 | 1 | None of these | Keep | In [1] versus [1,2] the tied ones share ranks 1 and 2. The first sample has rank sum 1.5. |
| bisect.js | 2 | 2 | Required callback | Reject | Both cases repeat a null callback type check. Neither tests interval bisection. A real function is needed. |
| error_function.js | 1 | 1 | None of these | Reject | The error function is zero at zero. Freezing the approximation bias of about minus 3e-8 would reject a more accurate implementation. |
| mean_simple.js | 1 | 1 | String literals only | Revise | An empty sequence has no mean. The extra detection only fixes the precise error string. |
| mean.js | 1 | 1 | String literals only | Revise | Empty data is a useful negative control. The gain only checks wording. |
| normal_distribution.js | 1 | 1 | String literals only | Revise | Standard deviation zero is outside the domain. The only additional mutation killed changed the error message. |
| r_squared.js | 1 | 1 | Required callback | Reject | A null regression function elicits an engine TypeError. This does not demonstrate the correct R-squared value for two samples. |
| reservoir_sample.js | 1 | 1 | Input type | Reject | Taking three from two should return both values. Passing null as the entropy source violates the signature. Omit it and recheck the deterministic short stream. |
| sample_variance.js | 1 | 1 | String literals only | Revise | Fewer than two observations correctly throws. Exact wording is the only new detection. |
| sign.js | 1 | 1 | Input type | Revise | The observed TypeError for a string is an error-path control. The sole gain protects wording and the input is outside the numeric domain. |
| standard_deviation.js | 2 | 2 | Input type | Reject | Both one-element samples contain strings. A single numeric value also has zero deviation. Use that valid input and repeat mutation testing. |
| sum.js | 1 | 3 | None of these | Keep | 0.5 plus MAX_SAFE_INTEGER and its negative is exactly 0.5. This independently checks compensation for floating-point cancellation. |
| variance.js | 1 | 3 | None of these | Keep | Empty input has no defined population variance. The exception detects two changed guards as well as a wording change. |
| weighted_linear_regression.js | 1 | 1 | String literals only | Revise | Empty points and weights should fail. The sole new detection changes the error string. Add a small known weighted fit before recommending a patch. |
| approx_equal.js | 1 | 1 | None of these | Keep | Identical nonzero inputs have relative error zero. They must compare equal at zero tolerance. This targeted boundary had prompt guidance. |
| gamma.js | 2 | 3 | Input type | Revise | For numeric minus one half, Gamma equals minus twice the square root of pi. Keep that independent reference within the precision budget. Drop the string input that relies on coercion and rerun. |
| bernoulli_distribution.js | 3 | 3 | None of these | Keep | Bernoulli probabilities include zero and one. The mass vectors [1,0] and [0,1] follow from [1-p,p]. Negative 0.1 must fail. Two boundary mutations and an error message were caught. |


## Inconclusive baselines

| File | Timed out | Affected source lines |
| --- | ---: | --- |
| gammaln.js | 6 | 3, 4, 35, 40, 44, 47 |
| permutation_test.js | 4 | 63, 81, 87, 94 |
| quickselect.js | 18 | 23, 47, 49, 50, 51, 52, 57, 61, 62, 66 |
| chi_squared_goodness_of_fit.js | 7 | 47, 57, 83, 95, 107 |
| combinations_replacement.js | 3 | 20, 38 |
| combinations.js | 2 | 23 |
| k_means_cluster.js | 9 | 22, 46, 75, 79, 86, 91, 107 |
| perceptron.js | 3 | 51, 91 |
| quantile_rank_sorted.js | 13 | 65, 68, 70, 71, 83, 84, 86, 87, 88 |
| silhouette.js | 3 | 60, 81, 138 |
| binomial_distribution.js | 10 | 28, 36, 61, 75, 78, 85 |
| extent.js | 2 | 22 |
| inverse_error_function.js | 1 | 50 |
| jenks_matrices.js | 4 | 24, 30, 38, 88 |
| kernel_density_estimation.js | 1 | 82 |
| max.js | 2 | 21 |
| min.js | 2 | 19 |
| mode_fast.js | 2 | 38 |
| mode_sorted.js | 1 | 46 |
| permutations_heap.js | 8 | 13, 17, 18, 33, 35, 37 |
| poisson_distribution.js | 7 | 48, 53, 54, 55, 58 |
| quantile.js | 12 | 27, 34, 61, 68, 77, 80, 87, 90, 93, 96, 100 |
| sample_rank_correlation.js | 3 | 22, 25, 32 |
| sample_skewness.js | 1 | 37 |
| scaled_root_mean_square.js | 2 | 30, 48 |
| standard_normal_table.js | 2 | 10, 30 |
| weighted_mean.js | 1 | 31 |
| weighted_quantile.js | 2 | 24, 33 |
| chunk.js | 3 | 26, 36 |
| ckmeans.js | 4 | 60, 83, 100, 149 |
| equal_interval_breaks.js | 1 | 35 |
| euclidean_distance.js | 3 | 9, 10, 11 |
| factorial.js | 2 | 28 |
| geometric_mean.js | 1 | 43 |
| harmonic_mean.js | 1 | 26 |
| jenks_breaks.js | 1 | 20 |
| log_average.js | 1 | 18 |
| make_matrix.js | 2 | 13, 15 |
| median_absolute_deviation.js | 1 | 18 |
| product.js | 2 | 14 |
| root_mean_square.js | 1 | 21 |
| sample_covariance.js | 1 | 40 |
| sample_kurtosis.js | 1 | 30 |
| sample_with_replacement.js | 1 | 27 |
| shuffle_in_place.js | 3 | 36, 39 |
| sum_nth_power_deviations.js | 2 | 28, 33 |
| unique_count_sorted.js | 2 | 18 |
| validate_weighted_input.js | 1 | 24 |
| weighted_variance.js | 1 | 23 |
