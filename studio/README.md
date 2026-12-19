# Gremlin Crew in Omega Studio

Studio runs one focused check on `src/approx_equal.js`. The CLI and Studio use the same five roles and the same test and mutation checks. The overnight CLI has its own file queue and checkpoint files. Starting Studio does not import historical CLI runs.

## Start locally

1. Follow the main README to install the Node packages and configure a working Tirion CLI. Keep the configured model running while you start a new workflow.
2. Clone simple-statistics at the revision in the main README. The default checkout is `../GremlinTarget` relative to the GremlinCrew repository. Set `GREMLIN_STUDIO_TARGET` to an absolute path to use another local checkout of that revision.
3. In the GremlinCrew root, run the following command with the official Omega CLI.

```sh
npx --yes @future-agi/omega@1.5.0 dev --workflow omega.workflow.mjs --host 127.0.0.1 --port 4191 --reload off --max-concurrent-runs 1
```

4. Open the link from your terminal, select **Gremlin Crew**, and run with `{}`. The adapter fixes the file and revision. It ignores any file path in the input. Open **Runs** to revisit the saved graph. Select **Reporter** to see the verified score, the proposed test and the evidence folder.
5. Stop a terminal-launched server with Ctrl+C. The saved traces stay in the local Studio store. Keep your Studio key and private access link out of screenshots, screen recordings, version control and chat.

A successful workflow can report a held or rejected patch. Only the full verification result counts. The Studio entry never publishes a patch or updates the benchmark repository.
