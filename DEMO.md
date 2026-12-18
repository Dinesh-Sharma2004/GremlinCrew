# A two minute and forty second walkthrough

| Time | Screen and narration |
| --- | --- |
| 0:00–0:20 | Show the existing test summary and the inclusive comparison in approx_equal.js. Ask whether the suite would notice a strict comparison. |
| 0:20–0:45 | Show the original Tirion session for the Omega workflow. Point out what needed correction and how a failed test exposed it. |
| 0:45–1:10 | Open a completed live run. Compare the original and replacement expressions at the same line. Explain how a surviving mutation signals a missing observation. |
| 1:10–1:35 | Open the proposed assertion and the three repeat logs. Show the exact before and after mutant sets. If held or rejected, explain why. |
| 1:35–2:05 | Use npm run recovery under its own ID. Show the process termination, restart at Judge, and reuse of all three suite results. The example uses a fixed test. |
| 2:05–2:25 | Show a real independent six-hour log and the actual SonarQube Cloud gate on main once available. Show PR promotion only if actually verified. |
| 2:25–2:40 | Finish in the morning report. Open Gremlin’s confession and the handoff for human review. |

## Submission checklist

- Register each participant on [Night Shift](https://www.wemakedevs.org/hackathons/nightshift).
- Publish only a reviewed, authorized repository. Exclude .env, local profile and raw checkout folders. Include the build disclosure.
- Connect SonarQube Cloud and verify the actual passing gate on the main branch.
- Preserve a separate uninterrupted Gremlin Crew run of six hours or more. An example, an interrupted drill, and a RelayProof log count as different work.
- Review the video while signed out. Keep it under three minutes. Submit the repository, Sonar project, actual log, demo and firsthand feedback by December 23, 2026 at 11:59 PM IST.
