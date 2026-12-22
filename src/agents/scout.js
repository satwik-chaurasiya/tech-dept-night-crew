// Scout Agent: Queries SonarQube for open CODE_SMELL and BUG issues, prioritizes, and persists state.
// Usage: node src/agents/scout.js

const fs = require('fs');
const path = require('path');
const { default: axios } = require('axios');
require('dotenv').config();
const statePath = path.join(__dirname, '../../runs/state.json');
const logPath = path.join(__dirname, '../../runs/night-shift.log');

// Utility: timestamped log
function sanitizeLogValue(value) {
  // Remove newlines and control characters for log safety
  return String(value).replace(/[\r\n]/g, ' ');
}
function log(msg) {
  const sanitizedMsg = sanitizeLogValue(msg);
  const line = `[${new Date().toISOString()}] scout: ${sanitizedMsg}\n`;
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
if (require.main === module) {
  run().catch(err => {
    console.error('Unhandled error:', err);
    process.exitCode = 1;
  });
}
