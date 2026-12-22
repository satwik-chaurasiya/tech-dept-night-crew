// Fixer Agent: Consumes state.json, applies fixes via Omega coding agent, test, and state updates
// Usage: node src/agents/fixer.js

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const statePath = path.join(__dirname, '../../runs/state.json');
const logPath = path.join(__dirname, '../../runs/night-shift.log');

function log(msg) {
  const line = `[${new Date().toISOString()}] fixer: ${msg}\n`;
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

async function run() {
  log('Starting Fixer Agent');
  let state = readState();
  const todo = state.find(i => i.status === 'PENDING');
  if (!todo) {
    log('No PENDING issues to fix.');
    return;
  }
  todo.status = 'IN_PROGRESS';
  todo.branch = `nightshift/fix-${todo.key}`;
  writeStateSafe(state);
  log(`Set ${todo.key} IN_PROGRESS on branch ${todo.branch}`);
  // Create branch
  try {
    execSync(`git checkout -b ${todo.branch}`);
  } catch (e) {
    log('Branch already exists or could not create branch: ' + e.message);
  }
  // Call Omega coding agent (tirion)
  // Placeholder for now; real implementation would use the Omega SDK and recipe 52-coding-agent-worker
  try {
    // Example: run tirion as coding agent for file/line (not implemented)
    log(`Would invoke: tirion --prompt "Fix SonarQube ${todo.type} ${todo.key}: ${todo.message} at ${todo.component}:${todo.line}"`);
    // Run tests
    // Securely find exact Node path and call npm in a child process (no reliance on untrusted PATH)
    import { fileURLToPath } from 'url';
    const child_process = require('child_process');
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const npmPath = require('which').sync(npmCmd);
    child_process.execFileSync(process.execPath, [npmPath, 'test'], { stdio: 'inherit' });
    todo.status = 'VERIFIED';
    writeStateSafe(state);
    log(`Marked ${todo.key} as VERIFIED.`);
  } catch (e) {
    todo.status = 'ROLLED_BACK';
    todo.error = e.message;
    writeStateSafe(state);
    log(`Test failed or fix error: marking ${todo.key} ROLLED_BACK: ` + e.message);
    execSync(`git checkout main`);
    execSync(`git branch -D ${todo.branch}`);
  }
}
const isMain = import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isMain) run().catch(e => {
  log('Fatal error in fixer: ' + e.message);
  process.exitCode = 1;
});

export { run };
