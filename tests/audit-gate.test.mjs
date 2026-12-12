import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateAudit, NODE_TAR_EXCEPTION } from '../build/audit-policy.mjs';

// Fixtures mirror the real `npm audit --prefix build/npm --json` shape: a
// top-level `vulnerabilities` map whose entries carry severity/range/fixAvailable.
const tarMajorFix = { name: 'tar', severity: 'high', range: '<=8.0.1', fixAvailable: { name: 'tar', version: '8.1.5', isSemVerMajor: true } };
const report = (vulnerabilities) => ({ vulnerabilities });
const TODAY = '2026-12-09';

test('excepts node-tar while its only remedy is the breaking tar 8 major', () => {
  const result = evaluateAudit(report({ tar: tarMajorFix }), { today: TODAY });
  assert.equal(result.expired, false);
  assert.deepEqual(result.excepted.map((item) => item.name), ['tar']);
  assert.equal(result.excepted[0].fixVersion, '8.1.5');
  assert.deepEqual(result.unexpected, []);
});

test('the time-box expires: the exception goes void and tar blocks again', () => {
  const result = evaluateAudit(report({ tar: tarMajorFix }), { today: '2027-03-10' }); // day after expires
  assert.equal(result.expired, true);
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['tar']);
});

test('the expiry boundary day itself still passes', () => {
  const result = evaluateAudit(report({ tar: tarMajorFix }), { today: NODE_TAR_EXCEPTION.expires });
  assert.equal(result.expired, false);
  assert.deepEqual(result.excepted.map((item) => item.name), ['tar']);
  assert.deepEqual(result.unexpected, []);
});

test('a high finding outside node-tar is never waived', () => {
  const result = evaluateAudit(report({
    tar: tarMajorFix,
    lodash: { name: 'lodash', severity: 'high', range: '<4.17.21', fixAvailable: { name: 'lodash', version: '4.17.21', isSemVerMajor: false } },
  }), { today: TODAY });
  assert.equal(result.expired, false);
  assert.deepEqual(result.excepted.map((item) => item.name), ['tar']);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['lodash']);
});

test('node-tar with an in-range (non-major) fix is no longer excepted', () => {
  const inRangeFix = { ...tarMajorFix, fixAvailable: { name: 'tar', version: '7.5.24', isSemVerMajor: false } };
  const result = evaluateAudit(report({ tar: inRangeFix }), { today: TODAY });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['tar']);
});

test('node-tar with no fix at all is not waived (re-review)', () => {
  const noFix = { ...tarMajorFix, fixAvailable: false };
  const result = evaluateAudit(report({ tar: noFix }), { today: TODAY });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['tar']);
});

test('a critical node-tar finding is excepted on the same major-only basis', () => {
  const critical = { ...tarMajorFix, severity: 'critical' };
  const result = evaluateAudit(report({ tar: critical }), { today: TODAY });
  assert.deepEqual(result.excepted.map((item) => [item.name, item.severity]), [['tar', 'critical']]);
  assert.deepEqual(result.unexpected, []);
});

test('below-threshold severities are ignored, matching --audit-level=high', () => {
  const result = evaluateAudit(report({
    minimatch: { name: 'minimatch', severity: 'moderate', range: '<4.2', fixAvailable: { name: 'minimatch', version: '4.2', isSemVerMajor: false } },
    debug: { name: 'debug', severity: 'low', range: '<0', fixAvailable: false },
  }), { today: TODAY });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected, []);
});

test('a clean build/npm tree passes and leaves the exception unexercised', () => {
  const result = evaluateAudit(report({}), { today: TODAY });
  assert.equal(result.expired, false);
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected, []);
});

test('the legacy auditReport-nested shape is accepted identically', () => {
  const nested = { auditReport: { vulnerabilities: { tar: tarMajorFix } } };
  const result = evaluateAudit(nested, { today: TODAY });
  assert.deepEqual(result.excepted.map((item) => item.name), ['tar']);
  assert.deepEqual(result.unexpected, []);
});

test('fails closed on report shapes it does not understand', () => {
  assert.throws(() => evaluateAudit({}, { today: TODAY }), /valid vulnerability report/);
  assert.throws(() => evaluateAudit({ vulnerabilities: [] }, { today: TODAY }), /valid vulnerability report/);
  assert.throws(() => evaluateAudit(report({ tar: null }), { today: TODAY }), /Malformed/);
  assert.throws(() => evaluateAudit(report({ tar: { severity: 'apocalyptic' } }), { today: TODAY }), /Unrecognized/);
});

test('the exception record is complete, dated, and self-documenting', () => {
  for (const field of ['package', 'filed', 'authorizedBy', 'expires', 'scope', 'rationale', 'reviewTrigger']) {
    assert.ok(NODE_TAR_EXCEPTION[field], `missing ${field}`);
  }
  assert.equal(NODE_TAR_EXCEPTION.package, 'tar');
  assert.ok(Array.isArray(NODE_TAR_EXCEPTION.controls) && NODE_TAR_EXCEPTION.controls.length >= 4);
  assert.ok(NODE_TAR_EXCEPTION.expires > NODE_TAR_EXCEPTION.filed, 'expiry must follow the filing date');
  assert.match(NODE_TAR_EXCEPTION.expires, /^\d{4}-\d{2}-\d{2}$/);
});

test('the gate is wired into npm audit, the syntax check, and the Makefile', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.scripts.audit, 'npm audit --audit-level=high && node build/audit-gate.mjs');
  assert.match(pkg.scripts.check, /node --check build\/audit-policy\.mjs/);
  assert.match(pkg.scripts.check, /node --check build\/audit-gate\.mjs/);
  const makefile = readFileSync('Makefile', 'utf8');
  assert.match(makefile, /^audit:\n\tnpm run audit\n/m);
});