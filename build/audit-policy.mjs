// Time-boxed audit exception for the build-only npm toolchain.
//
// WHY THIS EXISTS (read before changing):
// `npm audit --prefix build/npm` reports node-tar (<=8.0.1) as high severity.
// Every published fix for those advisories ships only in the breaking tar 8
// rewrite. The verified npm bootstrap pins npm 12.2.0, whose manifest declares
// `tar ^7.5.22`, and build/bootstrap-npm.mjs rejects a build/npm manifest that
// diverges from the pinned npm's own declared dependencies — so tar 8 cannot be
// adopted in-range. The finding is therefore unfixable in-range by design, not
// by oversight. See references/kube-agentmemory-npm-toolchain.md.
//
// This module is the pure, testable core. build/audit-gate.mjs is the thin CLI
// wrapper that runs `npm audit` and enforces the verdict. The exception record
// below is the authoritative, self-documenting security record: scope,
// rationale, authorization, expiry, compensating controls, and review trigger.
// Do not move the enforcement decision anywhere else.

// Gate threshold. Only these severities block; lower severities are reported
// nowhere by `npm audit --audit-level=high` either, so behavior is unchanged.
const GATE_SEVERITIES = new Set(['high', 'critical']);
const KNOWN_SEVERITIES = new Set(['info', 'low', 'moderate', 'high', 'critical']);

// The single reviewed exception. Time-boxed: it expires on `expires` and the
// gate fails closed after that date regardless of whether tar is still
// vulnerable, forcing an active re-review instead of a silent permanent pass.
export const NODE_TAR_EXCEPTION = {
  package: 'tar',
  filed: '2026-12-09',
  authorizedBy: 'DrOcX (2026-12-09)',
  expires: '2027-03-09',
  scope: 'build/npm tree only — the pinned npm 12.2.0 toolchain installed in the Dockerfile "dependencies" build stage. The application root tree is audited separately and contains no tar.',
  rationale: 'node-tar <=8.0.1 carries a large set of high-severity extraction advisories (the GHSA wave published around the tar 8 rewrite); every fix lands only in the breaking tar 8 release. The verified bootstrap pins npm 12.2.0, which declares tar ^7.5.22, and build/bootstrap-npm.mjs rejects a divergent manifest, so tar 8 cannot be adopted in-range.',
  controls: [
    'Tarballs are sha512 integrity-pinned in build/npm/package-lock.json (0 of 154 packages lack integrity).',
    'The npm toolchain (and tar) is installed to /opt/npm in the Dockerfile "dependencies" build stage only; the "runtime" stage copies /app/node_modules — the root tree, which has no tar — and never /opt/npm or /build/npm.',
    'The engine image (Dockerfile.engine) is distroless cc carrying only the iii binary: no npm, no node, no tar.',
    'The application root tree audits clean (0 vulnerabilities) and declares no tar dependency.',
    'The image vulnerability gate (tests/security-gate.mjs + tests/helpers/scan-policy.mjs) is unchanged and independent of this exception.',
  ],
  reviewTrigger: 'npm ships a release whose declared tar dependency range admits a fixed tar (>=8.0.2), or tar backports fixes into the 7.x line. On that signal: bump the pinned npm toolchain, regenerate the build/npm lock with that npm, remove this exception, and confirm `npm run audit` passes clean.',
};

// Pure evaluation of an `npm audit --json` report. Accepts both the top-level
// `vulnerabilities` shape and the older `auditReport.vulnerabilities` nesting so
// the gate behaves identically across npm versions. Throws (fail closed) on a
// report shape it does not understand rather than guessing.
export function evaluateAudit(report, { today, exception = NODE_TAR_EXCEPTION } = {}) {
  const vulnerabilities = report?.vulnerabilities ?? report?.auditReport?.vulnerabilities;
  if (!vulnerabilities || typeof vulnerabilities !== 'object' || Array.isArray(vulnerabilities)) {
    throw new Error('npm audit did not produce a valid vulnerability report');
  }
  const now = today ?? new Date().toISOString().slice(0, 10);
  const expired = now > exception.expires;
  // Once expired the exception is void: nothing is "covered", every high+
  // finding blocks, and the CLI reports the expiry so the operator re-reviews.
  const active = !expired;
  const excepted = [];
  const unexpected = [];
  for (const [name, finding] of Object.entries(vulnerabilities)) {
    if (!finding || typeof finding !== 'object') throw new Error(`Malformed audit record for ${name}`);
    if (!KNOWN_SEVERITIES.has(finding.severity)) {
      throw new Error(`Unrecognized severity "${finding.severity}" for ${name}`);
    }
    if (!GATE_SEVERITIES.has(finding.severity)) continue; // below the high+ gate
    const fix = finding.fixAvailable;
    // The exception applies only while the finding's sole remedy is a semver-
    // major bump (the breaking tar 8). An in-range fix, or no fix at all, means
    // the reviewed rationale no longer holds -> block and re-review.
    const majorOnlyFix = Boolean(fix && typeof fix === 'object' && fix.isSemVerMajor === true);
    if (active && name === exception.package && majorOnlyFix) {
      excepted.push({ name, severity: finding.severity, range: finding.range ?? null, fixVersion: fix.version ?? null });
    } else {
      unexpected.push({ name, severity: finding.severity, range: finding.range ?? null, fixAvailable: fix ?? null });
    }
  }
  return { expired, now, expires: exception.expires, excepted, unexpected };
}