// Tech Debt Night Crew overnight orchestrator
// Orchestrates scout, fixer, and auditor agents in a resilient nightly loop
// Usage: npm start (node src/index.js)

import 'dotenv/config';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOG_PATH = path.join(__dirname, '../runs/night-shift.log');
const STATE_PATH = path.join(__dirname, '../runs/state.json');
const REPORT_PATH = path.join(__dirname, '../runs/morning-report.html');

function log(msg) {
  const line = `[${new Date().toISOString()}] orchestrator: ${msg}\n`;
  fs.appendFileSync(LOG_PATH, line);
  console.log(line);
}

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_PATH)); } catch (_) { return []; }
}

async function runAgent(name, args = []) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', [path.join(__dirname, 'agents', name), ...args], { stdio: 'pipe' });
    let output = '';
    proc.stdout.on('data', d => { output += d.toString(); });
    proc.stderr.on('data', d => { output += d.toString(); });
    proc.on('exit', code => {
      log(`${name} exited with code ${code}`);
      if (code !== 0) log(`${name} output: ${output.trim()}`);
      resolve({ code, output });
    });
    proc.on('error', err => { log(`${name} crashed: ${err.message}`); reject(err); });
  });
}

async function overnightLoop({ shiftHours = 6, intervalMin = 10 }) {
  log('Night shift starting');
  const shiftEnd = Date.now() + shiftHours * 60 * 60 * 1000;
  try {
    while (Date.now() < shiftEnd) {
      log('Cycle: running scout...');
      await runAgent('scout.js');
      let state = readState();
      if (state.filter(i=>i.status==='PENDING').length === 0) {
        log('No PENDING issues, sleeping interval.');
        await new Promise(r=>setTimeout(r, intervalMin*60*1000));
        continue;
      }
      log('Cycle: running fixer...');
      await runAgent('fixer.js');
      log('Cycle: running auditor...');
      await runAgent('auditor.js');
      // Sleep interval
      await new Promise(r=>setTimeout(r, intervalMin*60*1000));
    }
  } catch(e) { log('Error in night shift: ' + e.message); }
  log('Night shift ends, running final reporting...');
  await runAgent('auditor.js');
  log('Shift completed. Report generated at ' + REPORT_PATH);
}

const isMain = import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isMain) {
  overnightLoop({ shiftHours: 6, intervalMin: 10 });
}

export { overnightLoop, runAgent, readState };
