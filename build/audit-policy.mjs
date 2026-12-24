// Time-boxed audit exceptions for the build-only npm toolchain.
//
// WHY THIS EXISTS (read before changing):
// `npm audit --prefix build/npm` reports node-tar (<=8.0.1) as high severity.
// Every published fix for those advisories ships only in the breaking tar 8
// rewrite. The verified npm bootstrap pins npm 12.2.3, whose manifest declares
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
  scope: 'build/npm tree only — the pinned npm 12.2.3 toolchain installed in the Dockerfile "dependencies" build stage. The application root tree is audited separately and contains no tar.',
  rationale: 'node-tar <=8.0.1 carries a large set of high-severity extraction advisories (the GHSA wave published around the tar 8 rewrite); every fix lands only in the breaking tar 8 release. The verified bootstrap pins npm 12.2.3, which declares tar ^7.5.22, and build/bootstrap-npm.mjs rejects a divergent manifest, so tar 8 cannot be adopted in-range.',
  controls: [
    'Tarballs are sha512 integrity-pinned in build/npm/package-lock.json (0 of 154 packages lack integrity).',
    'The npm toolchain (and tar) is installed to /opt/npm in the Dockerfile "dependencies" build stage only; the "runtime" stage copies /app/node_modules — the root tree, which has no tar — and never /opt/npm or /build/npm.',
    'The engine image (Dockerfile.engine) is distroless cc carrying only the iii binary: no npm, no node, no tar.',
    'The application root tree audits clean (0 vulnerabilities) and declares no tar dependency.',
    'The image vulnerability gate (tests/security-gate.mjs + tests/helpers/scan-policy.mjs) is unchanged and independent of this exception.',
  ],
  reviewTrigger: 'npm ships a release whose declared tar dependency range admits a fixed tar (>=8.0.2), or tar backports fixes into the 7.x line. On that signal: bump the pinned npm toolchain, regenerate the build/npm lock with that npm, remove this exception, and confirm `npm run audit` passes clean.',
};

// ---------------------------------------------------------------------------
// Second exception class: no-known-fix findings (added 2026-12-24, authorized
// by DrOcX).
//
// WHY A SECOND CLASS (read before changing):
// The node-tar record above covers one specific situation: a fix EXISTS but
// ships only in a semver-major release the verified bootstrap cannot adopt.
// On 2026-12-24 the build/npm audit began reporting promzard (and its vendor
// dependent init-package-json) as high severity with NO patched release at
// all: GHSA-fc4x-77cm-c82f (published 2026-11-12, modified 2026-12-21) covers
// every promzard version, fixAvailable is false, and the vendor-pinned
// init-package-json ^9.0.0 — npm 12.2.3's own declared dependency, asserted
// by build/bootstrap-npm.mjs — requires promzard ^4.0.0 in both existing 9.x
// releases. Like tar, the finding is unfixable in-range by design; unlike tar,
// there is no remedy to adopt even out-of-range.
//
// POLICY (DrOcX, 2026-12-24): findings with no known fix may be waived, but
// only under a per-advisory record whose timebox scales with the advisory's
// age at filing. The longer a no-fix finding has existed, the less likely a
// fix is coming: older findings get longer windows (less churn from forced
// re-reviews of a stable state) and fresh ones shorter windows (fixes and
// advisory re-scopes usually land within weeks of disclosure — promzard itself
// was re-scoped 39 days after publication, which is exactly why the December
// 12 gate was green and this finding appeared now). The window is a re-review
// deadline, not permission to forget: the gate fails closed on expiry, and
// every waiver auto-voids the moment the registry reports a fix
// (fixAvailable truthy), which forces the in-range bump instead of a silent
// pass. Coverage is all-or-nothing: a finding whose via carries any advisory
// the record does not cover blocks rather than being waived on the strength
// of one matching advisory (Codex P2 review finding, 2026-12-24).
// ---------------------------------------------------------------------------

// Age-at-filing -> exemption window. Tiers are evaluated in order; a null
// maxAgeDays means "no upper bound".
export const NO_KNOWN_FIX_WINDOW_TIERS = [
  { maxAgeDays: 89, windowDays: 60 },
  { maxAgeDays: 365, windowDays: 180 },
  { maxAgeDays: null, windowDays: 365 },
];

export function noKnownFixWindowDays(published, filed) {
  const ageDays = Math.floor((Date.parse(filed) - Date.parse(published)) / 86400000);
  if (!Number.isFinite(ageDays) || ageDays < 0) {
    throw new Error('noKnownFixWindowDays: advisory age must be a non-negative number of days');
  }
  for (const tier of NO_KNOWN_FIX_WINDOW_TIERS) {
    if (tier.maxAgeDays === null || ageDays <= tier.maxAgeDays) return tier.windowDays;
  }
  throw new Error('noKnownFixWindowDays: unreachable tier');
}

// Per-advisory records. Each is the authoritative, self-documenting security
// record: advisory, affected packages, dates, authorization, window, expiry,
// scope, rationale, compensating controls, and review trigger. Do not move the
// enforcement decision anywhere else.
export const NO_KNOWN_FIX_EXCEPTIONS = [
  {
    advisory: 'GHSA-fc4x-77cm-c82f',
    packages: ['promzard', 'init-package-json'],
    published: '2026-11-12',
    modified: '2026-12-21',
    filed: '2026-12-24',
    authorizedBy: 'DrOcX (2026-12-24)',
    windowDays: noKnownFixWindowDays('2026-11-12', '2026-12-24'), // advisory age 42d -> 60-day window
    expires: '2027-02-22', // filed + 60 days
    scope: 'build/npm tree only — the pinned npm 12.2.3 toolchain installed in the Dockerfile "dependencies" build stage. The application root tree is audited separately and contains neither package.',
    rationale: 'promzard <=4.0.0 (every published version) allows JavaScript code injection via context property names (CWE-94, CVSS 8.1). GHSA-fc4x-77cm-c82f reports no patched release, and the vendor-pinned init-package-json ^9.0.0 — npm 12.2.3\'s own declared dependency, manifest-match-asserted by build/bootstrap-npm.mjs — requires promzard ^4.0.0 in both existing 9.x releases. No in-range version fixes the finding.',
    controls: [
      'Tarballs are sha512 integrity-pinned in build/npm/package-lock.json (0 of 154 packages lack integrity).',
      'The npm toolchain (and promzard/init-package-json) is installed to /opt/npm in the Dockerfile "dependencies" build stage only; the "runtime" stage copies /app/node_modules — the root tree, which contains neither package — and never /opt/npm or /build/npm.',
      'The engine image (Dockerfile.engine) is distroless cc carrying only the iii binary: no npm, no node.',
      'The application root tree audits clean (0 vulnerabilities) and declares neither package.',
      'The waiver auto-voids the moment the audit registry reports a fix (fixAvailable truthy): the gate then blocks and forces the in-range bump.',
      'The image vulnerability gate (tests/security-gate.mjs + tests/helpers/scan-policy.mjs) is unchanged and independent of these exceptions.',
    ],
    reviewTrigger: 'A fixed promzard release, an npm release whose manifest drops or re-ranges init-package-json, or expiry on 2027-02-22 — whichever comes first. On that signal: remediate in-range (bump the pinned npm toolchain if needed and regenerate the build/npm lock with it), or file a fresh reviewed exception with a new timebox.',
  },
];

// Pure evaluation of an `npm audit --json` report. Accepts both the top-level
// `vulnerabilities` shape and the older `auditReport.vulnerabilities` nesting so
// the gate behaves identically across npm versions. Throws (fail closed) on a
// report shape it does not understand rather than guessing.
//
// Two time-boxed exception classes, both fail-closed:
// 1. node-tar: waived only while the breaking tar 8 rewrite is its sole remedy.
// 2. no-known-fix: a per-advisory record waives a high/critical finding only
//    while the registry reports no fix for it (fixAvailable falsy) and the
//    record's timebox has not expired. The moment a fix is reported the waiver
//    auto-voids and the finding blocks, forcing the in-range bump.
export function evaluateAudit(report, {
  today,
  exception = NODE_TAR_EXCEPTION,
  noKnownFix = NO_KNOWN_FIX_EXCEPTIONS,
} = {}) {
  const vulnerabilities = report?.vulnerabilities ?? report?.auditReport?.vulnerabilities;
  if (!vulnerabilities || typeof vulnerabilities !== 'object' || Array.isArray(vulnerabilities)) {
    throw new Error('npm audit did not produce a valid vulnerability report');
  }
  const now = today ?? new Date().toISOString().slice(0, 10);
  // Once a record is expired it is void: nothing under it is "covered", its
  // findings block again, and the CLI reports the expiry so the operator
  // re-reviews. (Same fail-closed semantics as the tar record.)
  const expired = now > exception.expires;
  const tarActive = !expired;
  const activeNoFix = noKnownFix.filter((rec) => now <= rec.expires);
  const expiredNoFix = noKnownFix.filter((rec) => now > rec.expires);

  const advisoryIdsOf = (finding) => (Array.isArray(finding.via) ? finding.via : [])
    .map((entry) => {
      if (!entry || typeof entry !== 'object' || typeof entry.url !== 'string') return null;
      const match = entry.url.match(/advisories\/(GHSA-[A-Za-z0-9-]+)/);
      return match ? match[1] : null;
    })
    .filter(Boolean);

  const waivedUnder = (name, finding, rec) => {
    if (!rec.packages.includes(name)) return false;
    // Auto-void: a reported fix means an in-range remedy exists -> block.
    if (finding.fixAvailable) return false;
    const ids = advisoryIdsOf(finding);
    // Coverage is all-or-nothing: every advisory cause in the finding's via
    // must be the recorded advisory. A via array carrying the recorded advisory
    // alongside any other uncovered advisory blocks the waiver instead of
    // waiving the whole package and silently suppressing the unrelated cause
    // (Codex P2 review finding, 2026-12-24).
    if (!ids.every((id) => id === rec.advisory)) return false;
    if (ids.length > 0) return true; // direct: the finding itself carries the recorded advisory
    // Transitive (one level): a via package that is itself vulnerable solely
    // under this same record in this same report (init-package-json via
    // promzard). The cause's own advisory set is held to the same all-or-nothing
    // rule, so a cause carrying an extra uncovered advisory cannot launder a
    // waiver onto its dependents.
    return (Array.isArray(finding.via) ? finding.via : []).some((dep) => {
      if (typeof dep !== 'string' || dep === name) return false;
      const cause = vulnerabilities[dep];
      if (!cause || cause.fixAvailable) return false;
      const causeIds = advisoryIdsOf(cause);
      return causeIds.length > 0 && causeIds.every((id) => id === rec.advisory);
    });
  };

  const excepted = [];
  const unexpected = [];
  for (const [name, finding] of Object.entries(vulnerabilities)) {
    if (!finding || typeof finding !== 'object') throw new Error(`Malformed audit record for ${name}`);
    if (!KNOWN_SEVERITIES.has(finding.severity)) {
      throw new Error(`Unrecognized severity "${finding.severity}" for ${name}`);
    }
    if (!GATE_SEVERITIES.has(finding.severity)) continue; // below the high+ gate
    const fix = finding.fixAvailable;
    // The tar exception applies only while the finding's sole remedy is a semver-
    // major bump (the breaking tar 8). An in-range fix, or no fix at all, means
    // the reviewed rationale no longer holds -> block and re-review.
    const majorOnlyFix = Boolean(fix && typeof fix === 'object' && fix.isSemVerMajor === true);
    if (tarActive && name === exception.package && majorOnlyFix) {
      excepted.push({ name, severity: finding.severity, range: finding.range ?? null, fixVersion: fix.version ?? null, class: 'node-tar' });
      continue;
    }
    const waiver = activeNoFix.find((rec) => waivedUnder(name, finding, rec));
    if (waiver) {
      const viaPackage = (Array.isArray(finding.via) ? finding.via : []).find(
        (dep) => typeof dep === 'string' && dep !== name && vulnerabilities[dep]
          && !vulnerabilities[dep].fixAvailable
          && advisoryIdsOf(vulnerabilities[dep]).includes(waiver.advisory),
      ) ?? null;
      excepted.push({
        name,
        severity: finding.severity,
        range: finding.range ?? null,
        class: 'no-known-fix',
        advisory: waiver.advisory,
        windowDays: waiver.windowDays,
        expires: waiver.expires,
        viaPackage,
      });
      continue;
    }
    unexpected.push({ name, severity: finding.severity, range: finding.range ?? null, fixAvailable: fix ?? null });
  }
  return { expired, now, expires: exception.expires, excepted, unexpected, expiredNoFix };
}