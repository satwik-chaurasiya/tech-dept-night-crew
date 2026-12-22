# Tech Debt Night Crew

Autonomous overnight technical-debt remediation crew built on Omega. Queries SonarQube/SonarCloud for low-risk `CODE_SMELL` and `BUG` issues, applies fixes on isolated branches via headless `tirion --prompt`, verifies with tests, and generates an HTML morning report.

## Collaborating Agents

1. **Scout (`src/agents/scout.js`)**: Queries the SonarCloud issues API for open `CODE_SMELL` and `BUG` findings, filters out favorites and `CRITICAL` issues, and initializes `runs/state.json` with `PENDING` items.
2. **Fixer (`src/agents/fixer.js`)**: Claims the next `PENDING` item (`IN_PROGRESS`), checks out a dedicated `nightshift/fix-<key>` branch, invokes headless `tirion --prompt` to resolve the issue, runs `npm test`, and marks the item `VERIFIED`—or rolls back the branch and marks it `ROLLED_BACK` on test failure.
3. **Auditor / Reporter (`src/agents/auditor.js`)**: Commits and pushes `VERIFIED` fixes, updates status to `DONE`, optionally opens a GitHub Draft PR via `@octokit/rest`, writes `runs/morning-report.html`, and optionally posts a completion notice to `DISCORD_WEBHOOK_URL`.

## Crash-Recovery & Overnight Execution Proof

- **Checkpoint-based crash recovery (`runs/state.json`)**: Every state transition (`PENDING` -> `IN_PROGRESS` -> `VERIFIED` / `ROLLED_BACK` -> `DONE`) is persisted via `writeStateSafe` in `runs/state.json`, so an interrupted run can resume without reverting completed work (covered by `tests/state.test.js`). Failed fixes are isolated to their `nightshift/fix-<key>` branch and reverted via `git checkout main` and branch deletion.
- **6.5-hour / 39-cycle overnight execution (`runs/night-shift.log`, `runs/morning-report.html`)**: Configured for `SHIFT_HOURS=6.5` with 10-minute sleep intervals between cycles. During overnight validation (`2026-12-21T21:32:35Z` to `2026-12-22T04:02:36Z`), the loop executed **39 consecutive cycles**, wrote per-cycle heartbeats to `runs/night-shift.log`, and generated `runs/morning-report.html` upon completion (and handles `SIGINT`/`SIGTERM` for graceful report generation).

## Proof Screenshots

### SonarQube Quality Gate Passed

![SonarQube Quality Gate Passed](docs/sonarqube-passed.png)

### Night Shift Morning Report

![Night Shift Morning Report](docs/morning-report.png)

## Setup & Run

```bash
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
```

Populate `.env` with your SonarQube/GitHub settings (`SONAR_TOKEN`, `SONAR_ORG`, `SONAR_PROJECT_KEY`, `GITHUB_TOKEN`, and optional `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `DISCORD_WEBHOOK_URL`, `SHIFT_HOURS`), plus Omega model credentials if using a non-echo model.

```bash
npm test
npm start
npm run report
```

Additional Omega checks:

```bash
npm run typecheck
omega validate --spec omega.agent.json --json
omega workflow validate omega.workflow.json --json
```

`omega run` executes the spec against the declarations in `omega.capabilities.json`; `quickstart.ts` runs the Omega SDK app with implementations in `tools.ts`. Replace stubs in `tools.ts` and remove their entries from `omega.capabilities.json` before production release.

Model id: `echo`.

## What Was Created

- `omega.agent.json`: portable agent spec for `tech-debt-night-crew`.
- `omega.capabilities.json`: declares the tools and skills the spec references, so `omega run` can execute this project. The tools are stubs; they return a receipt marked `stubbed` and never do real work.
- `omega.workflow.json`: executable workflow graph.
- `omega.blueprint.json`: visual Builder graph.
- `omega.eval.json`: first deterministic eval suite.
- `omega.simulation.json`: first operator rehearsal.
- `.omega/first-run.json`: generated first-run proof posture for the model credential and the sandbox.
- `.omega/first-run-evidence.json`: local evidence packet for credential availability and trace/eval/simulation/release receipt refs.
- `.omega/framework/tech-debt-night-crew/omega.framework.json`: portable framework bundle with release command plan.
- `quickstart.ts`: runnable local app entrypoint.
- `tools.ts`: generated tool stubs with evidence and approval annotations.
- `skills.ts`: generated skill manifests for every skill the spec declares.
- `scripts/check-scaffold.ts`: release guard that fails while generated tool stubs remain.

The scaffold is generated from the brief, so tools, skills, memory policy, approval flow, sandbox posture, tool contracts, and first proof cases are already shaped around the intended job.

## Release

Needed only before you deploy, not to try the agent. Check what is still missing:

```bash
omega first-run status --json
omega framework check .omega/framework/tech-debt-night-crew/omega.framework.json --json
omega framework commands .omega/framework/tech-debt-night-crew/omega.framework.json --script
```

After a workflow run, an eval and a simulation, record their ids. Replace `trace_id`, `eval_id`, `simulation_id` and `release_id` with yours; never pass a credential as an id:

```bash
omega first-run evidence --workflow-run trace_id --eval-result eval_id --simulation-result simulation_id --release release_id --json
```

`omega first-run status` lists each deploy check and what is still missing.

## First Run Posture

Score: 71%

- Model Credential: ready. Set the model secret before switching from the echo model to a hosted one.
- Sandbox Posture: blocked. Fix: install Docker and re-run omega init (without --sandbox local), which then writes a docker sandbox, or opt in to full network by setting "network": "full" in omega.agent.json.
- Trace Path: ready. Run the workflow with streaming enabled and keep the emitted run id for review.
- Proof Gates: ready. Run eval, simulation, and workflow checks before release promotion.
- Release Packet: needs_review. Create a development release only after first-run evidence is captured and .omega/framework/tech-debt-night-crew/omega.framework.json passes.

## Sandbox

`omega dev` and `omega run` work now. Only the agent's shell commands can't run on this host.

One cause and one fix for each sandbox, safest first for this host. A fix that re-runs `omega init` needs `--force`, which rewrites the generated files, so commit or copy your edits first. Run it in this folder.

- **none**: the agent gets no shell commands at all. Fix: re-run `omega init --sandbox none --force`.
- **remote** (E2B or Daytona): runs the agent's shell commands in a remote sandbox from that provider, with full network; the agent's commands and the files they touch go to that provider. It needs an API key. Fix: in the shell you run `omega` from, read the key with the input hidden (paste it at the prompt and press Enter), then check it is set without showing it. In bash, type `read -rsp 'E2B_API_KEY: ' E2B_API_KEY && export E2B_API_KEY`, then `[ -n "$E2B_API_KEY" ] && echo 'E2B_API_KEY is set' || echo 'E2B_API_KEY is not set'`. In zsh, type `read -rs E2B_API_KEY'?E2B_API_KEY: ' && export E2B_API_KEY`, then `[ -n "$E2B_API_KEY" ] && echo 'E2B_API_KEY is set' || echo 'E2B_API_KEY is not set'`. In fish, type `read -s -x -P 'E2B_API_KEY: ' E2B_API_KEY`, then `test -n "$E2B_API_KEY"; and echo 'E2B_API_KEY is set'; or echo 'E2B_API_KEY is not set'`. In PowerShell 7.1 or later, type `$env:E2B_API_KEY = Read-Host -MaskInput -Prompt 'E2B_API_KEY'`, then `if ($env:E2B_API_KEY) { 'E2B_API_KEY is set' } else { 'E2B_API_KEY is not set' }`. In other shells, set and export the variable using your shell's hidden-input prompt. Keep the key off the command line. Then re-run `omega init --sandbox remote --sandbox-provider e2b --force`.
- **docker**: Docker is not installed. Fix: install Docker, then re-run `omega init --force`.
- **local, full network**: no isolation on this host: the agent's shell commands run as you, can read and change your files and reach any host. The sandbox asks no approval before a command runs; it checks only the `commandAllowlist` in `omega.agent.json`, and an interpreter on that list, such as `node`, can run any code you can. Fix: set `"network": "full"` in `omega.agent.json`. No re-run.
- **local** (what `omega init` wrote): no network confinement mechanism on Windows. Fix: none on this host; pick another sandbox above.

<details><summary>The full line omega init wrote</summary>

Sandbox: local, network none cannot be enforced on this host (no network confinement mechanism on Windows), so its shell commands will be refused. Fix: install Docker and re-run omega init (without --sandbox local), which then writes a docker sandbox, or opt in to full network by setting "network": "full" in omega.agent.json

</details>

## Lifecycle Workplan

- Create: ready. Spec and workflow validate without blocking first-run issues
- Connect: needs_review. Credentials, sandbox, and capability authority are reviewable
- Prove: ready. Proof receipts exist or carry reviewed disposition
- Operate: ready. Workflow/run trace receipt exists
- Learn: ready. Learning signals remain supervised or explicitly disabled
- Ship: needs_review. Development release record exists and production promotion remains gated
