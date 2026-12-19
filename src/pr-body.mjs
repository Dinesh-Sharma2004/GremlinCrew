export const characterizationNotice =
  "characterization: expected values are the original's current outputs, review for correctness";
export function prBody(row) {
  const { oldScore, newScore, gains } = row.verdict;
  return [
    '## Gremlin Crew',
    ...(row.characterize ? ['', characterizationNotice] : []),
    '',
    `Added regression tests in \`${row.path}\` for \`${row.file}\`. There are no source file changes.`,
    '',
    `- Mutation score: ${oldScore.toFixed(1)}% → ${newScore.toFixed(1)}%`,
    `- ${gains.length} newly killed mutants, none lost`,
    `- Full suite passed ${row.passes} times`,
    '',
    'This PR stays a draft until the SonarQube Cloud gate passes on this exact head.',
    '',
    '## How to check',
    '',
    `1. Run \`node --test ${row.path}\`.`,
    `2. Rerun Stryker on \`${row.file}\` and compare the mutation score and killed mutants with the base branch.`,
    '',
    'Review the test-only change before merging. The team decides when to merge, and nothing merges automatically.',
  ].join('\n');
}
