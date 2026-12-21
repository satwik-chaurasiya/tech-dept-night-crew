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
const DEFAULT_SHIFT_HOURS = 6.5;
const DEFAULT_INTERVAL_MIN = 10;

function ensureRunsDir() {
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
}

function resolveShiftHours(overrideHours) {
  if (overrideHours !== undefined) return overrideHours;
  const raw = process.env.SHIFT_HOURS;
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return DEFAULT_SHIFT_HOURS;
}

function log(msg) {
  ensureRunsDir();
  const line = `[${new Date().toISOString()}] orchestrator: ${msg}\n`;
  fs.appendFileSync(LOG_PATH, line);
  console.log(line.trimEnd());
}

function readState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeFallbackReport() {
  ensureRunsDir();
  const state = readState();
  const logContent = fs.existsSync(LOG_PATH) ? fs.readFileSync(LOG_PATH, 'utf8') : '';
  const reportHtml =
    '<html><body style="background:#181818;color:#fafafa;font-family:sans-serif;"><h1>Night Shift Morning Report</h1>' +
    '<h2 style="color:#ff6666;">What Went Wrong / Rolled Back</h2><ul>' +
    state.filter(x => x.status === 'ROLLED_BACK').map(x => `<li>${x.key}: ${x.error || 'Unknown error.'}</li>`).join('') +
    '</ul><h2>Completed Fixes</h2><ul>' +
    state.filter(x => x.status === 'DONE').map(x => `<li>${x.key}: ${x.message}</li>`).join('') +
    '</ul><h2>Full Log</h2><pre>' +
    logContent + '</pre></body></html>';
  fs.writeFileSync(REPORT_PATH, reportHtml, 'utf8');
}

async function runAgent(name, args = [], { onSpawn, onExit } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', [path.join(__dirname, 'agents', name), ...args], { stdio: 'pipe' });
    if (onSpawn) onSpawn(proc);
    let output = '';
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (onExit) onExit(proc);
      fn(value);
    };
    proc.stdout.on('data', d => { output += d.toString(); });
    proc.stderr.on('data', d => { output += d.toString(); });
    proc.on('close', (code, signal) => {
      log(`${name} exited with code ${code}${signal ? ` (signal ${signal})` : ''}`);
      if (code !== 0 && output.trim()) log(`${name} output: ${output.trim()}`);
      finish(resolve, { code, signal, output });
    });
    proc.on('error', err => {
      log(`${name} crashed: ${err.message}`);
      finish(reject, err);
    });
  });
}

async function overnightLoop({
  shiftHours = resolveShiftHours(),
  intervalMin = DEFAULT_INTERVAL_MIN,
  agentRunner = runAgent,
} = {}) {
  const intervalMs = intervalMin * 60 * 1000;
  const shiftEnd = Date.now() + shiftHours * 60 * 60 * 1000;

  let stopRequested = false;
  let stopSignal = null;
  let isFinalizing = false;
  let activeSleepCancel = null;
  let activeChild = null;

  const sleep = (ms) => new Promise((resolve) => {
    if (stopRequested || ms <= 0) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      activeSleepCancel = null;
      resolve();
    }, ms);
    activeSleepCancel = () => {
      clearTimeout(timer);
      activeSleepCancel = null;
      resolve();
    };
  });

  const handleSignal = (signal) => {
    if (stopRequested) return;
    stopRequested = true;
    stopSignal = signal;
    log(`Received ${signal}; stopping after current step and generating morning report...`);
    if (activeSleepCancel) activeSleepCancel();
    if (!isFinalizing && activeChild && !activeChild.killed) {
      try {
        activeChild.kill(signal);
      } catch (_) {}
    }
  };

  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);

  log(`Night shift starting (shiftHours=${shiftHours}, intervalMin=${intervalMin})`);
  let cycle = 0;

  try {
    while (Date.now() < shiftEnd && !stopRequested) {
      cycle += 1;
      log(`Heartbeat: cycle #${cycle} starting`);

      try {
        log(`Cycle #${cycle}: running scout...`);
        await agentRunner('scout.js', [], {
          onSpawn: (proc) => { activeChild = proc; },
          onExit: () => { activeChild = null; },
        });
        if (stopRequested) break;

        const state = readState();
        const pendingCount = state.filter(i => i.status === 'PENDING').length;

        if (pendingCount === 0) {
          log(`Cycle #${cycle}: no PENDING issues.`);
        } else {
          log(`Cycle #${cycle}: found ${pendingCount} PENDING issue(s), running fixer...`);
          await agentRunner('fixer.js', [], {
            onSpawn: (proc) => { activeChild = proc; },
            onExit: () => { activeChild = null; },
          });
          if (stopRequested) break;

          log(`Cycle #${cycle}: running auditor...`);
          await agentRunner('auditor.js', [], {
            onSpawn: (proc) => { activeChild = proc; },
            onExit: () => { activeChild = null; },
          });
          if (stopRequested) break;
        }

        const remainingMin = Math.max(0, (shiftEnd - Date.now()) / 60000);
        log(`Heartbeat: cycle #${cycle} complete (pending=${pendingCount}, remainingMin=${remainingMin.toFixed(1)})`);
      } catch (e) {
        activeChild = null;
        log(`Error in cycle #${cycle}: ${e.message}`);
        const remainingMin = Math.max(0, (shiftEnd - Date.now()) / 60000);
        log(`Heartbeat: cycle #${cycle} errored (remainingMin=${remainingMin.toFixed(1)})`);
      }

      if (stopRequested) break;
      const remainingMs = shiftEnd - Date.now();
      if (remainingMs <= 0) break;

      const sleepMs = Math.min(intervalMs, remainingMs);
      log(`Sleeping ${(sleepMs / 60000).toFixed(1)} min until next cycle...`);
      await sleep(sleepMs);
    }
  } finally {
    isFinalizing = true;
    activeChild = null;
    try {
      log(stopSignal ? `Night shift interrupted by ${stopSignal}; running final reporting...` : 'Night shift ends, running final reporting...');
      const reportResult = await agentRunner('auditor.js', []);
      if ((reportResult && reportResult.code !== 0) || !fs.existsSync(REPORT_PATH)) {
        writeFallbackReport();
      }
      log('Shift completed. Report generated at ' + REPORT_PATH);
    } catch (e) {
      log('Error during final reporting: ' + e.message);
      writeFallbackReport();
    } finally {
      process.off('SIGINT', handleSignal);
      process.off('SIGTERM', handleSignal);
    }
  }
}

const isMain = import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isMain) {
  await overnightLoop().catch((err) => {
    log(`Fatal orchestrator error: ${err.message}`);
    process.exitCode = 1;
  });
}

export { overnightLoop, runAgent, readState, resolveShiftHours };
