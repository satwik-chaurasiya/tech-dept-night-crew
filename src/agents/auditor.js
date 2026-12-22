// Auditor & Reporter Agent: Finalizes work, opens PRs, rolls back failures, generates dashboard, posts to Discord
// Usage: node src/agents/auditor.js

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { Octokit } from '@octokit/rest';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const statePath = path.join(__dirname, '../../runs/state.json');
const logPath = path.join(__dirname, '../../runs/night-shift.log');

function log(msg) {
  const line = `[${new Date().toISOString()}] auditor: ${msg}\n`;
  fs.appendFileSync(logPath, line);
  console.log(line);
}

function writeStateSafe(state) {
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

function readState() {
  if (!fs.existsSync(statePath)) return [];
  return JSON.parse(fs.readFileSync(statePath));
}

async function openDraftPr(todo) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    log('Missing GITHUB_TOKEN');
    return;
  }
  const octokit = new Octokit({ auth: token });
  const owner = (process.env.GITHUB_REPO_OWNER||'').trim();
  const repo = (process.env.GITHUB_REPO_NAME||'').trim();
  if (!owner || !repo) {
    log('Set GITHUB_REPO_OWNER and GITHUB_REPO_NAME in .env to enable PR creation.');
    return;
  }
  try {
    await octokit.pulls.create({ owner, repo, head: todo.branch, base: 'main', title: `Night Shift Fix: ${todo.key}`, body: todo.message, draft: true });
    log(`Opened Draft PR for ${todo.key}`);
  } catch (e) {
    log(`Failed to open PR for ${todo.key}: ${e.message}`);
  }
}

async function run() {
  log('Starting Auditor & Reporter Agent');
  let state = readState();
  for (const todo of state) {
    if (todo.status === 'VERIFIED') {
      // Commit, push branch, and open PR
      try {
        execSync('git add . && git commit -m "Automated SonarQube fix for ' + todo.key + '" && git push origin ' + todo.branch);
        todo.status = 'DONE';
        writeStateSafe(state);
        log(`Committed and pushed fix for ${todo.key}`);
        await openDraftPr(todo);
      } catch (e) {
        log('Failed to push or open PR: ' + e.message);
      }
    } else if (todo.status === 'ROLLED_BACK' && todo.error) {
      log(`Rolled back ${todo.key}. Error: ${todo.error}`);
      // No action besides reporting
    }
  }
  // Generate report
  try {
    const reportHtml = '<html><body style="background:#181818;color:#fafafa;font-family:sans-serif;"><h1>Night Shift Morning Report</h1>' +
      '<h2 style="color:#ff6666;">What Went Wrong / Rolled Back</h2><ul>' +
      state.filter(x => x.status==='ROLLED_BACK').map(x => `<li>${x.key}: ${x.error||'Unknown error.'}</li>`).join('') +
      '</ul><h2>Completed Fixes</h2><ul>' +
      state.filter(x => x.status==='DONE').map(x => `<li>${x.key}: ${x.message}</li>`).join('') +
      '</ul><h2>Full Log</h2><pre>' +
      fs.readFileSync(logPath, 'utf8') + '</pre></body></html>';
    fs.writeFileSync(path.join(__dirname, '../../runs/morning-report.html'), reportHtml);
    log('Report generated: runs/morning-report.html');
    // Optionally post to Discord
    if (process.env.DISCORD_WEBHOOK_URL) {
      await axios.post(process.env.DISCORD_WEBHOOK_URL, { content: 'Night Shift complete! See dashboard.' });
      log('Posted summary to Discord.');
    }
  } catch (e) {
    log('Failed to generate report: ' + e.message);
  }
}
const isMain = import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isMain) run().catch(e => {
  log('Fatal error in auditor: ' + e.message);
  process.exitCode = 1;
});

export { run, openDraftPr };
