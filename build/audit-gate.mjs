// Thin CLI gate for the build/npm audit. Mirrors tests/security-gate.mjs:
// runs the scanner, delegates the decision to the pure policy in audit-policy.mjs,
// keeps every finding visible (stdout + GITHUB_STEP_SUMMARY), and fails closed.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { evaluateAudit, NODE_TAR_EXCEPTION } from './audit-policy.mjs';

const scan = spawnSync('npm', ['audit', '--prefix', 'build/npm', '--json'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  shell: process.platform === 'win32',
});
if (scan.error) throw new Error(`Failed to run npm audit: ${scan.error.message}`);

let report;
try {
  report = JSON.parse(scan.stdout);
} catch (error) {
  throw new Error(`npm audit returned no parseable JSON: ${error.message}${scan.stderr ? `\n${scan.stderr}` : ''}`);
}

const result = evaluateAudit(report);
const total = result.excepted.length + result.unexpected.length;
const heading = `build/npm audit: ${total} high/critical finding(s), ${result.excepted.length} covered by the time-boxed node-tar exception, ${result.unexpected.length} blocking`;
console.log(heading);
for (const item of result.excepted) {
  const fix = item.fixVersion ? `only fix is ${item.fixVersion} (semver-major)` : 'only fix is a semver-major bump';
  console.log(`  excepted: ${item.name} (${item.severity}${item.range ? `, ${item.range}` : ''}) — ${fix}; exception expires ${result.expires}`);
}
for (const item of result.unexpected) {
  const fix = item.fixAvailable ? `fix:${JSON.stringify(item.fixAvailable)}` : 'no fix reported';
  console.error(`  BLOCKING: ${item.name} (${item.severity}${item.range ? `, ${item.range}` : ''}) — ${fix}`);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${heading}\n`);
}

if (result.expired) {
  console.error(`ERROR: the node-tar audit exception EXPIRED on ${NODE_TAR_EXCEPTION.expires} (filed ${NODE_TAR_EXCEPTION.filed}, authorized by ${NODE_TAR_EXCEPTION.authorizedBy}).`);
  console.error(`Re-review required: ${NODE_TAR_EXCEPTION.reviewTrigger}`);
  console.error('If the finding is still unfixable in-range, file a new reviewed exception with a fresh expiry; otherwise remediate.');
  process.exitCode = 1;
} else if (result.unexpected.length) {
  console.error('ERROR: high/critical findings outside the reviewed node-tar exception are not waived. Remediate them or file a new reviewed exception.');
  process.exitCode = 1;
} else if (!result.excepted.length) {
  console.log('build/npm audit: no high/critical findings; the node-tar exception is not currently exercised (the tar fix may have shipped — review and remove it).');
}