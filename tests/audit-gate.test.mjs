import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  evaluateAudit,
  NODE_TAR_EXCEPTION,
  NO_KNOWN_FIX_EXCEPTIONS,
  NO_KNOWN_FIX_WINDOW_TIERS,
  noKnownFixWindowDays,
} from '../build/audit-policy.mjs';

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

// --- no-known-fix exception class (added 2026-12-24, authorized by DrOcX) ---

// Hermetic fixture record mirroring the real promzard record's shape, with
// dates independent of the real record so tests never drift with it.
const noFixRecord = {
  advisory: 'GHSA-fc4x-77cm-c82f',
  packages: ['promzard', 'init-package-json'],
  published: '2026-11-12',
  filed: '2026-12-24',
  authorizedBy: 'DrOcX (2026-12-24)',
  windowDays: 60,
  expires: '2027-02-22',
  scope: 'fixture',
  rationale: 'fixture',
  controls: ['fixture'],
  reviewTrigger: 'fixture',
};
const promzardNoFix = {
  name: 'promzard',
  severity: 'high',
  range: '*',
  fixAvailable: false,
  via: [{ url: 'https://github.com/advisories/GHSA-fc4x-77cm-c82f' }],
};
const initPackageJsonNoFix = {
  name: 'init-package-json',
  severity: 'high',
  range: '*',
  fixAvailable: false,
  via: ['promzard'],
};

test('a no-known-fix finding is waived under its advisory record', () => {
  const result = evaluateAudit(report({ promzard: promzardNoFix }), { today: TODAY, noKnownFix: [noFixRecord] });
  assert.equal(result.expired, false);
  assert.deepEqual(result.excepted.map((item) => [item.name, item.class]), [['promzard', 'no-known-fix']]);
  assert.equal(result.excepted[0].advisory, 'GHSA-fc4x-77cm-c82f');
  assert.equal(result.excepted[0].expires, '2027-02-22');
  assert.deepEqual(result.unexpected, []);
});

test('the transitive dependent is waived through the record package', () => {
  const result = evaluateAudit(report({ 'init-package-json': initPackageJsonNoFix, promzard: promzardNoFix }), {
    today: TODAY,
    noKnownFix: [noFixRecord],
  });
  assert.deepEqual(result.excepted.map((item) => item.name).sort(), ['init-package-json', 'promzard']);
  const dep = result.excepted.find((item) => item.name === 'init-package-json');
  assert.equal(dep.viaPackage, 'promzard');
  assert.deepEqual(result.unexpected, []);
});

test('the timebox expires: the waiver goes void and the findings block again', () => {
  const result = evaluateAudit(report({ promzard: promzardNoFix, 'init-package-json': initPackageJsonNoFix }), {
    today: '2027-02-23', // day after the fixture record expires
    noKnownFix: [noFixRecord],
  });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name).sort(), ['init-package-json', 'promzard']);
  assert.deepEqual(result.expiredNoFix.map((rec) => rec.advisory), ['GHSA-fc4x-77cm-c82f']);
});

test('the expiry boundary day itself still passes', () => {
  const result = evaluateAudit(report({ promzard: promzardNoFix }), { today: noFixRecord.expires, noKnownFix: [noFixRecord] });
  assert.deepEqual(result.excepted.map((item) => item.name), ['promzard']);
  assert.deepEqual(result.unexpected, []);
  assert.deepEqual(result.expiredNoFix, []);
});

test('the waiver auto-voids the moment a fix is reported', () => {
  const fixed = {
    ...promzardNoFix,
    fixAvailable: { name: 'promzard', version: '4.0.1', isSemVerMajor: false },
  };
  const result = evaluateAudit(report({ promzard: fixed }), { today: TODAY, noKnownFix: [noFixRecord] });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['promzard']);
});

test('a different advisory under the same package name is not waived', () => {
  const other = {
    ...promzardNoFix,
    via: [{ url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' }],
  };
  const result = evaluateAudit(report({ promzard: other }), { today: TODAY, noKnownFix: [noFixRecord] });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['promzard']);
});

test('a finding carrying the recorded advisory plus an uncovered advisory blocks', () => {
  // Codex P2 (2026-12-24): a via array with two advisory objects must not be
  // waived on the strength of one matching record; the uncovered cause must
  // block rather than be silently suppressed alongside the covered one.
  const multiCause = {
    ...promzardNoFix,
    via: [
      { url: 'https://github.com/advisories/GHSA-fc4x-77cm-c82f' },
      { url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' },
    ],
  };
  const result = evaluateAudit(report({ promzard: multiCause }), { today: TODAY, noKnownFix: [noFixRecord] });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['promzard']);
});

test('a transitive dependent carrying an extra uncovered advisory is not waived', () => {
  const dep = {
    ...initPackageJsonNoFix,
    via: ['promzard', { url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' }],
  };
  const result = evaluateAudit(report({ 'init-package-json': dep, promzard: promzardNoFix }), {
    today: TODAY,
    noKnownFix: [noFixRecord],
  });
  // promzard stays waived (its own via is solely the recorded advisory), but
  // the dependent's via carries an uncovered cause, so it blocks.
  assert.deepEqual(result.excepted.map((item) => item.name), ['promzard']);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['init-package-json']);
});

test('a transitive cause carrying an extra uncovered advisory does not launder a waiver', () => {
  const causeWithExtra = {
    ...promzardNoFix,
    via: [
      { url: 'https://github.com/advisories/GHSA-fc4x-77cm-c82f' },
      { url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' },
    ],
  };
  const result = evaluateAudit(report({ 'init-package-json': initPackageJsonNoFix, promzard: causeWithExtra }), {
    today: TODAY,
    noKnownFix: [noFixRecord],
  });
  // Neither is waived: the cause blocks directly (it carries an uncovered
  // advisory), and the dependent's transitive cause check fails the same rule.
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name).sort(), ['init-package-json', 'promzard']);
});

test('an in-range fixable finding outside any record is never waived', () => {
  const fixable = {
    name: 'glob',
    severity: 'high',
    range: '<10',
    fixAvailable: { name: 'glob', version: '10.0.0', isSemVerMajor: false },
  };
  const result = evaluateAudit(report({ glob: fixable }), { today: TODAY, noKnownFix: [noFixRecord] });
  assert.deepEqual(result.excepted, []);
  assert.deepEqual(result.unexpected.map((item) => item.name), ['glob']);
});

test('mixed report: tar major-only plus the no-fix promzard chain, nothing blocks', () => {
  const result = evaluateAudit(report({
    tar: tarMajorFix,
    promzard: promzardNoFix,
    'init-package-json': initPackageJsonNoFix,
  }), { today: TODAY, noKnownFix: [noFixRecord] });
  assert.deepEqual(result.excepted.map((item) => item.name).sort(), ['init-package-json', 'promzard', 'tar']);
  assert.deepEqual(result.unexpected, []);
});

test('window tiers scale with the advisory age at filing', () => {
  const filed = '2026-06-01';
  const daysAgo = (n) => new Date(Date.parse(filed) - n * 86400000).toISOString().slice(0, 10);
  assert.equal(noKnownFixWindowDays(daysAgo(0), filed), 60);
  assert.equal(noKnownFixWindowDays(daysAgo(89), filed), 60); // boundary: still tier 1
  assert.equal(noKnownFixWindowDays(daysAgo(90), filed), 180); // boundary: tier 2
  assert.equal(noKnownFixWindowDays(daysAgo(365), filed), 180); // boundary: still tier 2
  assert.equal(noKnownFixWindowDays(daysAgo(366), filed), 365); // boundary: tier 3
  assert.equal(noKnownFixWindowDays('2026-11-12', '2026-12-24'), 60); // the real promzard filing: age 42d
  assert.throws(() => noKnownFixWindowDays('2026-12-25', '2026-12-24'), /non-negative/);
});

test('the exported tiers drive the window function and are ordered', () => {
  assert.ok(Array.isArray(NO_KNOWN_FIX_WINDOW_TIERS) && NO_KNOWN_FIX_WINDOW_TIERS.length >= 2);
  let previousMax = -1;
  let previousWindow = 0;
  for (const tier of NO_KNOWN_FIX_WINDOW_TIERS) {
    if (tier.maxAgeDays !== null) {
      assert.ok(tier.maxAgeDays > previousMax, 'tier max ages must increase');
      previousMax = tier.maxAgeDays;
    }
    assert.ok(tier.windowDays > previousWindow, 'tier windows must increase with age');
    previousWindow = tier.windowDays;
  }
});

test('the no-known-fix records are complete, dated, and self-consistent', () => {
  assert.ok(Array.isArray(NO_KNOWN_FIX_EXCEPTIONS) && NO_KNOWN_FIX_EXCEPTIONS.length >= 1);
  for (const rec of NO_KNOWN_FIX_EXCEPTIONS) {
    for (const field of ['advisory', 'packages', 'published', 'filed', 'authorizedBy', 'windowDays', 'expires', 'scope', 'rationale', 'reviewTrigger']) {
      assert.ok(rec[field], `missing ${field}`);
    }
    assert.ok(Array.isArray(rec.packages) && rec.packages.length >= 1);
    assert.ok(Array.isArray(rec.controls) && rec.controls.length >= 4);
    assert.match(rec.advisory, /^GHSA-[A-Za-z0-9-]+$/);
    assert.ok(rec.expires > rec.filed, 'expiry must follow the filing date');
    assert.equal(rec.windowDays, noKnownFixWindowDays(rec.published, rec.filed), 'window must match the age-at-filing tier');
    const expected = new Date(Date.parse(rec.filed) + rec.windowDays * 86400000).toISOString().slice(0, 10);
    assert.equal(rec.expires, expected, 'expiry must equal filed + window');
  }
});

test('the real promzard record covers exactly the packages the audit reports', () => {
  const rec = NO_KNOWN_FIX_EXCEPTIONS.find((item) => item.advisory === 'GHSA-fc4x-77cm-c82f');
  assert.ok(rec, 'the promzard record must be filed');
  assert.deepEqual(rec.packages.slice().sort(), ['init-package-json', 'promzard']);
  assert.equal(rec.authorizedBy, 'DrOcX (2026-12-24)');
});