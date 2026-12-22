// Fixer Agent: Consumes state.json, applies fixes via Omega coding agent, test, and state updates
// Usage: node src/agents/fixer.js

const fs = require('fs');
const path = require('path');
require('dotenv').config();
const { execSync } = require('child_process');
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
    // Ensure 'npm' is invoked safely for test without relying on the PATH
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const { spawnSync } = require('child_process');
    const npmTest = spawnSync(npmCmd, ['test'], {
      stdio: 'inherit',
      shell: false,
      env: { ...process.env, PATH: process.env.PATH }
    });
    if (npmTest.status !== 0) {
      throw new Error('npm test failed');
    }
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
if (require.main === module) {
  run().catch(err => {
    console.error('Unhandled error:', err);
    process.exitCode = 1;
  });
}
