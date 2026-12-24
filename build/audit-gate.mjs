// Thin CLI gate for the build/npm audit. Mirrors tests/security-gate.mjs:
// runs the scanner, delegates the decision to the pure policy in audit-policy.mjs,
// keeps every finding visible (stdout + GITHUB_STEP_SUMMARY), and fails closed.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { evaluateAudit, NODE_TAR_EXCEPTION } from './audit-policy.mjs';

// S4036 (OS commands must not rely on PATH resolution): never invoke npm by its
// bare name. Run the audit through the current Node binary (process.execPath,
// absolute) and npm's own cli.js, also absolute. npm sets npm_execpath when it
// starts a script; fall back to the npm-cli.js bundled beside the Node executable.
function resolveNpmCli() {
  const candidates = [];
  if (process.env.npm_execpath) candidates.push(process.env.npm_execpath);
  const nodeDir = path.dirname(process.execPath);
  candidates.push(
    path.resolve(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('audit-gate could not locate npm-cli.js; run the audit via `npm run audit`');
}

const scan = spawnSync(process.execPath, [resolveNpmCli(), 'audit', '--prefix', 'build/npm', '--json'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
if (scan.error) throw new Error(`Failed to run npm audit: ${scan.error.message}`);

let report;
try {
  report = JSON.parse(scan.stdout);
} catch (error) {
  const stderrDetail = scan.stderr ? `\n${scan.stderr}` : '';
  throw new Error(`npm audit returned no parseable JSON: ${error.message}${stderrDetail}`);
}

const result = evaluateAudit(report);
const tarExcepted = result.excepted.filter((item) => item.class === 'node-tar');
const noFixExcepted = result.excepted.filter((item) => item.class === 'no-known-fix');
const total = result.excepted.length + result.unexpected.length;
const heading = `build/npm audit: ${total} high/critical finding(s), ${tarExcepted.length} covered by the time-boxed node-tar exception, ${noFixExcepted.length} covered by no-known-fix exceptions, ${result.unexpected.length} blocking`;
console.log(heading);
for (const item of tarExcepted) {
  const fix = item.fixVersion ? `only fix is ${item.fixVersion} (semver-major)` : 'only fix is a semver-major bump';
  const range = item.range ? `, ${item.range}` : '';
  console.log(`  excepted: ${item.name} (${item.severity}${range}) — ${fix}; exception expires ${result.expires}`);
}
for (const item of noFixExcepted) {
  const range = item.range ? `, ${item.range}` : '';
  const via = item.viaPackage ? `, blocked by ${item.viaPackage}` : '';
  console.log(`  excepted (no-known-fix): ${item.name} (${item.severity}${range}${via}) — ${item.advisory}, no patched release; ${item.windowDays}-day window; expires ${item.expires}`);
}
for (const item of result.unexpected) {
  const fix = item.fixAvailable ? `fix:${JSON.stringify(item.fixAvailable)}` : 'no fix reported';
  const range = item.range ? `, ${item.range}` : '';
  console.error(`  BLOCKING: ${item.name} (${item.severity}${range}) — ${fix}`);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${heading}\n`);
}

if (result.expired) {
  console.error(`ERROR: the node-tar audit exception EXPIRED on ${NODE_TAR_EXCEPTION.expires} (filed ${NODE_TAR_EXCEPTION.filed}, authorized by ${NODE_TAR_EXCEPTION.authorizedBy}).`);
  console.error(`Re-review required: ${NODE_TAR_EXCEPTION.reviewTrigger}`);
  console.error('If the finding is still unfixable in-range, file a new reviewed exception with a fresh expiry; otherwise remediate.');
  process.exitCode = 1;
} else if (result.expiredNoFix.length) {
  for (const rec of result.expiredNoFix) {
    console.error(`ERROR: no-known-fix exception for ${rec.advisory} (${rec.packages.join(', ')}) EXPIRED on ${rec.expires} (filed ${rec.filed}, authorized by ${rec.authorizedBy}).`);
    console.error(`Re-review required: ${rec.reviewTrigger}`);
  }
  console.error('Remediate the finding in-range, or file a fresh reviewed exception with a new timebox. The gate fails closed until then.');
  process.exitCode = 1;
} else if (result.unexpected.length) {
  console.error('ERROR: high/critical findings outside the reviewed exceptions are not waived. Remediate them or file a new reviewed exception.');
  process.exitCode = 1;
} else if (!result.excepted.length) {
  console.log('build/npm audit: no high/critical findings; the node-tar exception is not currently exercised (the tar fix may have shipped — review and remove it).');
}