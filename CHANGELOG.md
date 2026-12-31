# Changelog

## [0.1.8] - 2026-12-30

- Pin `ws` to 8.23.4 to fix GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr, GHSA-8862-65x6-997w and GHSA-25qv-j4h4-x525, which block the application security audit.
- Expose `graph.retrievalBudgetMs` in Helm to configure the time allowed for graph enrichment during search. Validate the upstream range of 100 to 10000 ms and preserve the upstream default when unset.

## [0.1.7] - 2026-12-24

- Update AgentMemory to 0.9.40, taking the current upstream release instead of the 0.9.36 proposed in #46. Its dependency set matches 0.9.35, keeping the engine on the upstream-pinned iii 0.25.1; the iii 0.28.0 engine image from #45 stays blocked while upstream pins iii-sdk and @iii-dev/helpers to 0.25.1 as a set.
- Track the verified npm build tool at 12.2.3. The build manifest now matches npm 12.2.3's declared dependencies (ten patch-range updates), the build lock is the exact output of that npm, and six locked resolutions advance with the new minimums. The node-tar exception is unchanged: npm 12.2.3 still declares tar ^7.5.22, the breaking tar 8 rewrite remains the only fix, and the exception keeps its 2027-03-09 expiry.
- Update docker/setup-docker-action to 5.8.0 at a verified commit pin, superseding #48.
- Add a second time-boxed audit-exception class for build/npm findings with no known fix: per-advisory records whose window scales with the advisory's age at filing (60, 180, or 365 days), auto-voided the moment the registry reports a fix, and failing closed on expiry. File the first record under it — promzard and its dependent init-package-json (GHSA-fc4x-77cm-c82f): every promzard version is affected with no patched release, and the vendor-pinned init-package-json ^9.0.0 requires promzard ^4.0.0, so the finding is unfixable in-range. 60-day window to 2027-02-22, authorized by DrOcX 2026-12-24. The node-tar exception is unchanged.

## [0.1.6] - 2026-12-09

- Update AgentMemory to 0.9.35, taking the current upstream release instead of the 0.9.34 proposed in #38. Its dependency set matches 0.9.33, keeping the engine on the upstream-pinned iii 0.25.1; the iii 0.26.1 set from #37 stays blocked on the upstream worker runtime.
- Fix the three critical cross-spawn advisories (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) that failed the nightly root audit by taking 7.1.2 within the locked @modelcontextprotocol/sdk range. The root tree now audits clean.
- Update setup-node to 7.2.0, anchore/scan-action to 7.4.3, anchore/sbom-action to 0.24.4 and sigstore/cosign-installer to 4.1.4 (Cosign v3.1.5) at verified commit pins, superseding #39.
- Keep the npm build lock at the exact output of the verified npm 12.2.0 bootstrap. Its node-tar advisories stay open because every npm release through 12.2.3 declares tar ^7.5.22 and the fixes ship only in the breaking tar 8 rewrite; the build tool exists only in the Dockerfile build stage and never enters a runtime image.
- Route the `build/npm` audit through a time-boxed exception gate (`build/audit-gate.mjs` + `build/audit-policy.mjs`). The node-tar high finding is waived only while the breaking tar 8 major remains its sole remedy; any other high/critical finding, an in-range tar fix, or the 2027-03-09 expiry fails the gate. Scope, rationale, compensating controls, and the review trigger are recorded in the policy module.

## [0.1.5] - 2026-11-15

- Add Helm model values for OpenAI, Anthropic, Gemini, MiniMax, and OpenRouter, with custom endpoint values for OpenAI, Anthropic, and MiniMax. Keep LLM processing off by default.
- Add typed Helm values for OpenAI request settings, memory features, viewer origins, summary batching, and embedding providers. Keep existing environment-based configuration compatible.
- Document the graph index migration required for legacy stores where the viewer graph appears empty after upgrading AgentMemory.

## [0.1.4] - 2026-11-15

- Prevent pod eviction as iii's trace archive grows. Default the configurable `engine.workVolumeSizeLimit` to 4 GiB and raise the engine's ephemeral-storage budget.
- Test a Helm upgrade from 0.1.3 and keep authenticated Ingress live events connected while the engine work volume is under disk load.

## [0.1.3] - 2026-11-13

- Update AgentMemory to 0.9.33 with its matching iii 0.25.1 engine and SDK. Start the pinned HTTP and state workers with Worker Compose, retaining the existing PVC and database path.
- Serve viewer live events over authenticated HTTP through the existing HTTPS Ingress. Add an upgrade test from 0.1.2 and exercise OIDC, live events, and memory with WebSocket upgrades rejected.
- Update dotenv to 18.0.10 and the npm build lock's ci-info to 4.5.0. Update Azure's Helm setup action to 5.1.0 for its Undici security fixes and keep the npm build lock's undici 8.12.4 update.
- Refresh the npm build lock with @npmcli/package-json 8.0.1, cacache 21.0.2, and tar 7.5.23.
- Patch both Distroless images with Copa before scanning. Block publication on High or Critical image findings with known fixes. Run the Ingress suite once on amd64 and check that the viewer can load a migrated memory.

## [0.1.2] - 2026-10-14

- Preserve Vault secret filename case so file-backed credentials match their configured paths.
- Render PVC template `apiVersion` and `kind` to prevent Argo CD server-side diff drift.
- Name new Kubernetes resources after the Helm release; preserve existing StatefulSet/PVC names with `fullnameOverride` during upgrades.
- Bind the iii stream listener to port 443 by default so the viewer WebSocket uses the UI HTTPS ingress or Gateway API route.
- Make the stream listener port configurable through `engine.streamPort` / `III_STREAM_PORT`, including the restricted bind capability for ports below 1024.
- Reject stream ports that collide with fixed pod listeners, including OAuth2 Proxy and Caddy while UI SSO is enabled.
- Reject `III_STREAM_PORT` overrides through both `env` and `extraEnv`, including references, to keep the app, engine and Caddy on the same stream port.
- Route UI HTTP/WebSocket requests through OAuth2 Proxy and a private stock Caddy sidecar, using standard Ingress/Gateway API backends without upstream patches or custom proxy code.
- Validate WebSocket origins against chart configuration, strip backend credentials and preserve bearer API access on its separate route; no ingress session affinity is required.
- Cover authenticated UI/WebSocket access through the UI Service in integration tests; image scanning remains limited to the application and engine images built by this project.
- Allow only `NET_BIND_SERVICE` on the Caddy container to execute the official image's file-capability binary directly, without copying it at startup.

## [0.1.1] - 2026-10-14

- Update checkout to 7.0.1, setup-node to 7.1.0, upload-artifact to 7.0.2,
  download-artifact to 8.0.2 and setup-helm to 5.0.1 at verified vendor commits.
- Update dotenv to 18.0.8 and refresh the application dependency lock.
- Stage grouped Dependabot version updates through develop and keep npm tool
  updates within vendor dependency ranges, verified again during bootstrap.
- Keep the upstream-supported iii engine/SDK pair at 0.22.1; newer engines remove
  the worker configuration lifecycle required by agentmemory 0.9.30.

## [0.1.0] - 2026-10-14

- Initial locked agentmemory container build with built-in local embeddings.
- Secure single-writer StatefulSet Helm chart with retained storage, Vault file injection,
  environment/file credentials, Traefik Ingress and Gateway API examples.
- Dependency audit, Anchore container scanning and disposable Kind integration
  tests before image/chart publication.
- Token-free SonarQube Cloud Automatic Analysis through its GitHub App, with
  source/test configuration and separate PR quality-gate setup.
- Optional external OAuth2 Proxy sidecar for UI-only SSO on a separate hostname,
  preserving standard bearer-token agent integrations.
- Native engine sidecar and shutdown flush delay to retain vector checkpoints
  across Pod replacement and Helm reinstall.
- Opt-in API OIDC protection, Entra and local Keycloak examples, Azure Key Vault
  CSI file mounts and documented resource sizing.
- Develop staging and main-only releases with upstream-version/latest image
  aliases, OCI charts and GitHub Release artifacts.
- Google Distroless Debian 13 throughout: debug build stage with audited,
  checksum-verified npm and shell-free nonroot app/engine runtimes.
- Shared locked npm tooling for CI and builds to preserve platform metadata
  during dependency-lock freshness checks.
- API bearer/OIDC integration waits for replacement Service routing before checking
  authentication, while preserving strict HTTP and NetworkPolicy assertions.
- Hardened npm bootstrap destinations and private extraction directories,
  script-free CI installation, bounded worker downloads, simpler credential and
  readiness handling, and adjustable ephemeral-storage budgets for all containers.
- Numeric Service targets support the engine sidecar on Kubernetes 1.30–1.32;
  headless Services expose the actual listener even with custom API ports or OIDC.
- Single release-version source, generated Helm package metadata, keyless image
  signatures, image/chart provenance, signed architecture SBOMs and annotated release tags.
- Retryable release publication reuses tags at the tested commit and incomplete
  drafts, uploads all assets before publishing, and preserves published releases.
