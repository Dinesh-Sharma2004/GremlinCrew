# Gremlin Crew in Omega Studio

Start the unattended queue with `npm run night` after setup. In enhanced Studio, the **Night shift** panel shows the latest full public benchmark shift, file count, current role and last event time. Progress refreshes about once a minute. The monitor only reads public benchmark summaries from this machine. For private targets, open the local report.

**Single-file demo** reveals the optional Studio input for a focused check on `src/approx_equal.js`. The native map and result belong to that separate Studio check. Both paths use the same five roles and verification checks. Opening Studio alone does not start another overnight job.

## Enhanced Studio

The enhanced launcher uses Omega Studio 1.5.0. It copies the installed distribution into the ignored local .omega folder, adds the Gremlin Crew presentation layer, preserves the native workflow, authentication and CSP nonce, and starts a separate loopback server and run store. The original installation and port 4191 stay available. The launcher expects the pinned version because it uses Studio's visible controls and layout.

Install the project dependencies, configure Tirion and clone the pinned target as described below. From the GremlinCrew root run

```sh
npm exec --package=@future-agi/omega@1.5.0 -- node studio/start.mjs
```

With a local installation you can also set GREMLIN_OMEGA_DIR to the directory containing the installed omega.mjs and run `node studio/start.mjs`. Open the private link printed by Omega. Its default address here is [Gremlin Crew on port 4192](http://127.0.0.1:4192/#/e/gremlincrew). If prompted, use your local Studio key privately. A port already in use may cause Omega to select another port.

- **Fit all** shows all seven nodes and switches to Map on narrow screens. Choose a stage to inspect the native node. The graph fits automatically when resized.
- **Single-file demo** and then **Expand** open the optional JSON editor. Leave the prefilled value unchanged. The UI never changes the workflow's input permissions.
- **File inspector** shows the current Studio receipt when available. The run menu also includes the published 84-file CLI excerpt. Pick a file and a step to see the recorded evidence. The published excerpt has probe locations, counts and outcomes. It omits per-mutant diffs, generated tests and private identifiers.
- **Open report.json** reads a local CLI report in the browser tab. For the full comparison, select a file from runs/<id>/report.json. Source highlighting requires the exact public benchmark checkout. No private report is automatically included in the server page. Refresh the tab to drop manually opened data. Reports from an active run are snapshots.
- **Offline copy** uses `node studio/export.mjs RUN_ID` for one completed shift or multiple space-separated IDs. Open `.omega/gremlin/inspection.html` to see the files or `.omega/gremlin/edge-cases.html` to start with the comparison. The inspector contains local test evidence. Keep it out of Git, screenshots of private code and public submissions.

An expanded result preserves the original response under **Show raw output**. A held check can still finish all seven stages. No target publication is enabled by the launcher. Stop a terminal-launched instance with Ctrl+C. Each launch creates a local UI copy in .omega/gremlin.

## Edge cases

Open **Edge cases** in the workflow or file inspector. The first case shows a passing check followed by a rerun for the same commit. The old function returned `OK` while the rerun was still running. The corrected function waits for matching completed checks. Choose **Fixed** to see cases that changed, **Unchanged** for controls or **Failing** for remaining mismatches. The totals always cover the entire run.

| Group | Before | After | What changed |
| --- | ---: | ---: | --- |
| Test data | 5/10 | 10/10 | Both proposal formats reject numbers that would change value during JSON serialization. Zero, false and nested null values still work. |
| PR gate | 5/10 | 10/10 | Every returned Sonar check for the exact head must agree with the PR gate. The inputs simulate responses. |
| CI replay | 4/8 | 8/8 | An illustrative job tracker handles duplicates, retries, out-of-order delivery and conflicting results. |

To regenerate [the comparison](scenarios.json), run `node scenarios/compare.mjs` at the project root in a trusted clone containing commit `fdadc10bd0b57ea97470fde2f95b66ce0210f3c6`. The script loads those historical modules into a fresh run directory and compares them with the working tree on Omega. CI replay uses two implementations in [job-stream.mjs](../scenarios/job-stream.mjs). The replay makes no model calls and opens no PR. Restart the enhanced launcher or regenerate the offline report to load the updated results. Use `node --test tests/scenarios.test.mjs` to test the current code, including all 120 delivery orders of five events.

### Layout

The layout adapts [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Gremlin Crew uses a compact input, a persistent seven-step tracker, teal selection markers, text status labels and a dark source pane. The list and code scroll independently so the selected file, result and controls stay together. Small displays use a file selector and wrapped source lines.

## Original Studio

1. Follow the main README to install the Node packages and configure a working Tirion CLI. Keep the configured model running while you start a new workflow.
2. Clone simple-statistics at the revision in the main README. The default checkout is `../GremlinTarget` relative to the GremlinCrew repository. Set `GREMLIN_STUDIO_TARGET` to an absolute path to use another local checkout of that revision.
3. In the GremlinCrew root, run the following command with the official Omega CLI.

```sh
npx --yes @future-agi/omega@1.5.0 dev --workflow omega.workflow.mjs --host 127.0.0.1 --port 4191 --reload off --max-concurrent-runs 1
```

4. Open the link from your terminal, select **Gremlin Crew**, and run with `{}`. The adapter fixes the file and revision. It ignores any file path in the input. Open **Runs** to revisit the saved graph. Select **Reporter** to see the verified score, the proposed test and the evidence folder.
5. Stop a terminal-launched server with Ctrl+C. The saved traces stay in the local Studio store. Keep your Studio key and private access link out of screenshots, screen recordings, version control and chat.

A successful workflow can report a held or rejected patch. Only the full verification result counts. The Studio entry never publishes a patch or updates the benchmark repository.
