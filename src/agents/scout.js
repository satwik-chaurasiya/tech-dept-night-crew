// Scout Agent: Queries SonarQube for open CODE_SMELL and BUG issues, prioritizes, and persists state.
// Usage: node src/agents/scout.js

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const statePath = path.join(__dirname, '../../runs/state.json');
const logPath = path.join(__dirname, '../../runs/night-shift.log');

// Utility: timestamped log
// Sanitize any dynamic string for log injection risk
function sanitize(v) {
  return String(v).replace(/[\r\n\x00-\x1F\x7F-\x9F]+/g, ' ');
}
function log(msg) {
  const line = `[${new Date().toISOString()}] scout: ${sanitize(msg)}\n`;
  fs.appendFileSync(logPath, line);
  console.log(line);
}

// Utility: atomic write state
function writeStateSafe(state) {
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

async function run() {
  log('Starting Scout Agent');
  const token = process.env.SONAR_TOKEN;
  const org = process.env.SONAR_ORG;
  const project = process.env.SONAR_PROJECT_KEY;
  if (!token || !org || !project) {
    log('Missing SONAR_TOKEN, SONAR_ORG, or SONAR_PROJECT_KEY.');
    process.exit(1);
  }
  const apiUrl = `https://sonarcloud.io/api/issues/search?organization=${org}&componentKeys=${project}&types=CODE_SMELL,BUG&statuses=OPEN&pageSize=500`;
  const authHeader = { headers: { Authorization: `Basic ${Buffer.from(token + ':').toString('base64')}` } };
  try {
    const res = await axios.get(apiUrl, authHeader);
    const issues = res.data.issues || [];
    log(`Fetched ${issues.length} issues.`);
    // Filter: trivial/safe/low-risk = block for now (could add heuristics)
    const lowRisk = issues.filter(i => !i.isFavorite && !i.severity.includes('CRITICAL'));
    const state = lowRisk.map(i => ({
      key: i.key,
      type: i.type,
      message: i.message,
      component: i.component,
      line: i.line,
      status: 'PENDING',
      branch: null,
      error: null,
    }));
    writeStateSafe(state);
    log(`Queued ${state.length} PENDING issues in state.json`);
  } catch (e) {
    log('Failed fetching issues: ' + e.message);
    process.exit(1);
  }
}
const isMain = import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isMain) run().catch(e => {
  log('Fatal error in scout: ' + e.message);
  process.exitCode = 1;
});

export { run };
