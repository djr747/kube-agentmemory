# Runtime configuration

This repository packages upstream agentmemory 0.9.40 with iii 0.25.1. The
application package and all transitive packages are locked in `package-lock.json`.
`Dockerfile.engine` copies the unchanged iii 0.25.1 binary into Google's current
Distroless C/C++ runtime to refresh its OS/OpenSSL libraries. Both app and engine
images use this project's release version and are built, tested and published together.
Google Distroless and iii images support amd64/arm64 and require no DHI credentials.
The upstream [0.9.40 release](https://github.com/rohitg00/agentmemory/releases/tag/v0.9.40)
pins both `iii-sdk` and `@iii-dev/helpers` to 0.25.1. Keep the npm packages and
engine image matched to that pin; evaluate any engine-only change against the
published upstream package and the packaged-chart integration suite.
Build and runtime both use Google's Distroless Debian 13 image family. The
Node builder uses `:debug`, which provides BusyBox. It downloads pinned npm CLI
source and verifies SHA-512 integrity before extraction. Its vendor-bundled
dependencies are removed and replaced with the complete, separately locked and
audited tree in `build/npm`; every package archive is integrity-verified before
extraction. This allows compatible security patches without waiting for a new
npm bundle. Bootstrap also checks npm's dependency ranges against the verified
source archive; replacing an individual dependency with a new major version
requires a compatible npm release. Full `npm audit` covers both dependency locks. The
`build/npm` audit is enforced by `build/audit-gate.mjs`, which carries two
time-boxed exception classes. The node-tar exception is waived only while the
breaking tar 8 rewrite remains its sole remedy. A second class covers findings
with no known fix: a per-advisory record whose window scales with the advisory's
age at filing (60, 180, or 365 days), auto-voided the moment the registry reports
a fix and failing closed on expiry. The gate still fails on any other
high/critical finding, an in-range fix, or an expired record. The scope,
rationale, compensating controls, and review trigger of every record are in
`build/audit-policy.mjs`. Only production
dependencies are copied into the app's `:nonroot` runtime; neither npm nor
BusyBox is shipped. The engine also uses Distroless Debian 13. The iii vendor
image is only an artifact source for its unchanged binary/data directories.
The builder approves install scripts only for the pinned ONNX Runtime and
protobuf packages needed by local embeddings. Review/update those pins when
updating dependencies.
Optional `image.digest` and `engine.image.digest` override tags for immutable
local deployments. The chart appVersion tracks this project's release, not
the upstream package version.

The container supplies these fixed Kubernetes runtime settings:

| Variable | Value |
| --- | --- |
| `HOME` | `/data/home` |
| `AGENTMEMORY_DATA_DIR` | `/data` |
| `HF_HOME` | `/data/models` |
| `XDG_CACHE_HOME` | `/data/cache` |
| `AGENTMEMORY_EXPORT_ROOT` | `/data/exports` |
| `SNAPSHOT_DIR` | `/data/snapshots` |
| `STANDALONE_PERSIST_PATH` | `/data/local.db` |
| `III_ENGINE_URL` | `ws://127.0.0.1:49134` |
| `AGENTMEMORY_URL` | `http://127.0.0.1:3111` |
| `III_REST_PORT`, `III_VIEWER_PORT` | `3111`, `3113` |
| `III_TELEMETRY_ENABLED` | `false` |

The engine sidecar starts Worker Compose from its writable work volume with the
default name `worker-compose.yaml`. The manifest pins the upstream HTTP and state
workers. The state worker opens the existing `/data/state_store.db` on the PVC.
Viewer updates use authenticated HTTP SSE at `/agentmemory/viewer/events`; the
former `engine.streamPort` setting is ignored. Keep HTTPS 443 at the ingress.
REST uses
internal port 3111; optional SSO adds OAuth2 Proxy on port 4180 and private Caddy
on localhost:4181. `caddy.image` and `caddy.resources` configure the external
sidecar image and resources. `service.port` can change the primary ClusterIP's
public port (default 3111); its numeric target remains 3111, or 4180 with API OIDC.
Numeric targets support the engine's restartable init container on Kubernetes
1.30–1.32. The headless Service advertises the actual REST/proxy listener port,
3111 or 4180, because its DNS records return Pod IPs without port translation.
The worker manager binds loopback; the separate viewer and engine metrics
ports are not published. Use the optional [UI SSO route](oauth2-proxy.md), or
port-forward Pod port 3113 to localhost for trusted local inspection.
The application has no Kubernetes API token or RBAC permissions.

`env` accepts non-secret upstream environment variables. `extraEnv` supports
Kubernetes `valueFrom` references; `envFrom` supports an existing Secret or
ConfigMap. `extraVolumes` and `extraVolumeMounts` support externally managed
credentials, TLS certificates and other required files. Never commit plaintext
credentials into Helm values: Helm stores those values in release metadata.
Use [Secrets Store CSI](csi-secrets.md) for Azure Key Vault or another file
provider, and [resource sizing](resources.md) for CPU/memory requests and limits.

| Feature | Variables |
| --- | --- |
| API authentication (required) | `AGENTMEMORY_SECRET` (minimum 32 characters) |
| Local embeddings (default) | `EMBEDDING_PROVIDER=local` |
| OpenAI-compatible LLM | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`, `OPENAI_REASONING_EFFORT`, `OPENAI_TIMEOUT_MS` |
| Dedicated OpenAI-compatible embeddings | `EMBEDDING_PROVIDER=openai`, `OPENAI_EMBEDDING_API_KEY`, `OPENAI_EMBEDDING_BASE_URL`, `OPENAI_EMBEDDING_MODEL`, `OPENAI_EMBEDDING_DIMENSIONS` |
| Anthropic | `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_MODEL` |
| Gemini | `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `GEMINI_MODEL` |
| OpenRouter | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_EMBEDDING_MODEL` |
| Other embeddings | `VOYAGE_API_KEY`, `COHERE_API_KEY`, `EMBEDDING_PROVIDER` |
| MiniMax | `MINIMAX_API_KEY`, `MINIMAX_BASE_URL`, `MINIMAX_MODEL` |
| LLM behavior | `AGENTMEMORY_AUTO_COMPRESS`, `CONSOLIDATION_ENABLED`, `GRAPH_EXTRACTION_ENABLED`, `AGENTMEMORY_REFLECT`, `MAX_TOKENS`, `FALLBACK_PROVIDERS`, `AGENTMEMORY_LLM_TIMEOUT_MS` |
| Allowed browser origins | `VIEWER_ALLOWED_ORIGINS` (comma-separated HTTPS origins) |
| Search/context | `BM25_WEIGHT`, `VECTOR_WEIGHT`, `TOKEN_BUDGET`, `MAX_OBS_PER_SESSION` |
| Index checkpoint interval | `AGENTMEMORY_INDEX_SAVE_INTERVAL_MS` (chart default 2000 ms) |
| Summaries | `SUMMARIZE_CHUNK_SIZE`, `SUMMARIZE_CHUNK_CONCURRENCY` |
| Backups | `SNAPSHOT_ENABLED`, `SNAPSHOT_INTERVAL`, `SNAPSHOT_DIR` |
| Teams | `TEAM_MODE`, `TEAM_ID`, `USER_ID` |
| Agent tagging/filtering | `AGENT_ID`, `AGENTMEMORY_AGENT_SCOPE=shared` or `isolated` |

All other upstream settings are accepted through `env`/`extraEnv`/`envFrom`.
The full reference is the versioned upstream
[environment example](https://github.com/rohitg00/agentmemory/blob/v0.9.40/.env.example).
Set `llm.provider` to select an LLM provider. The default leaves LLM processing
off. A single configured custom endpoint selects its provider when
`llm.provider` is empty. Set `llm.provider` explicitly if more than one custom
endpoint is configured. Gemini and OpenRouter use the service URLs built into
AgentMemory.

| Provider | Model value | Custom endpoint | Credential |
| --- | --- | --- | --- |
| `anthropic` | `llm.anthropic.model` | `llm.anthropic.endpoint` | `ANTHROPIC_API_KEY` |
| `gemini` | `llm.gemini.model` | Built in | `GEMINI_API_KEY` or `GOOGLE_API_KEY` |
| `minimax` | `llm.minimax.model` | `llm.minimax.endpoint` | `MINIMAX_API_KEY` |
| `openai` | `llm.openai.model` | `llm.openai.endpoint` | `OPENAI_API_KEY` |
| `openrouter` | `llm.openrouter.model` | Built in | `OPENROUTER_API_KEY` |

```yaml
llm:
  openai:
    endpoint: http://litellm.models.svc.cluster.local:4000/v1
    model: local-tier1
```

Supply the selected provider's credential through an existing secret source.
Set `llm.openai.reasoningEffort` and `llm.openai.timeoutMs` for
`OPENAI_REASONING_EFFORT` and `OPENAI_TIMEOUT_MS`.

| Helm value | AgentMemory environment variable |
| --- | --- |
| `features.autoCompress` | `AGENTMEMORY_AUTO_COMPRESS` |
| `features.consolidation` | `CONSOLIDATION_ENABLED` |
| `features.graphExtraction` | `GRAPH_EXTRACTION_ENABLED` |
| `features.slots` | `AGENTMEMORY_SLOTS` |
| `features.reflection` | `AGENTMEMORY_REFLECT` |
| `graph.retrievalBudgetMs` | `AGENTMEMORY_GRAPH_BUDGET_MS` |
| `viewer.allowedOrigins` | `VIEWER_ALLOWED_ORIGINS` (list of HTTP or HTTPS origins) |
| `summarization.chunkSize` | `SUMMARIZE_CHUNK_SIZE` |
| `summarization.chunkConcurrency` | `SUMMARIZE_CHUNK_CONCURRENCY` |

Explicit chart values take precedence over matching entries in `env`. Unset
values inherit the existing configuration. All five feature switches default
off. Reflection requires slots. Use an empty origin list to clear a legacy
allowlist and use the upstream loopback defaults.

Graph retrieval defaults to 500 ms in AgentMemory. Set
`graph.retrievalBudgetMs` to an integer from 100 to 10000 to allow more time for
graph enrichment before search falls back to keyword and vector results. A
larger budget may increase search latency. This setting is independent of
`features.graphExtraction`.

Choose embeddings independently with `embeddings.provider`. The chart defaults
to `local`. Set it to `""` to disable embeddings. The chart also accepts
`openai`, `voyage`, `cohere`, `gemini`, and `openrouter`.

| Embedding provider | Credential | Optional provider settings |
| --- | --- | --- |
| `local` | None | Built-in model |
| `openai` | `OPENAI_EMBEDDING_API_KEY` or `OPENAI_API_KEY` | `embeddings.openai.endpoint`, `.model`, and `.dimensions` |
| `voyage` | `VOYAGE_API_KEY` | Built-in endpoint and model |
| `cohere` | `COHERE_API_KEY` | Built-in endpoint and model |
| `gemini` | `GEMINI_API_KEY` | Built-in endpoint and model |
| `openrouter` | `OPENROUTER_API_KEY` | `embeddings.openrouter.model` and `.dimensions` |

OpenAI embeddings use `OPENAI_BASE_URL` when the embedding-specific endpoint
is unset. See the [external provider example](../examples/external-provider.yaml).

The upstream API validates one bearer secret per server instance. For distinct
credentials per agent, use a separate Helm release for each agent, with its own
Secret or Vault role/path, service account, PVC and TLS hostname. Use separate
namespaces if Kubernetes access must also be isolated. Configure each Vault role
to read only that agent's path and bind only its namespace/service account. Do
not reuse `fullnameOverride` or `persistence.existingClaim` between those releases.
`AGENT_ID` and recall filtering within one instance are logical memory scopes;
they do not replace per-agent authentication or authorization.

Every credential listed below accepts either its environment variable or a
`_FILE` path to a raw UTF-8 file, with one trailing newline removed:

```text
AGENTMEMORY_SECRET OPENAI_API_KEY OPENAI_EMBEDDING_API_KEY ANTHROPIC_API_KEY
GEMINI_API_KEY GOOGLE_API_KEY OPENROUTER_API_KEY MINIMAX_API_KEY
VOYAGE_API_KEY COHERE_API_KEY AGENTMEMORY_REDIS_URL
```

Use `secretFiles` to set `_FILE` paths. `AGENTMEMORY_ENV_FILE` optionally reads
a dotenv file containing only those credential names. No shell code is sourced
or expanded. Environment variables and raw file selectors take precedence over
dotenv. Simultaneous direct and `_FILE` values fail startup. Credentials and
provider clients are boot-static: restart the StatefulSet after rotation.

NetworkPolicy defaults permit API callers in the release namespace, cluster DNS,
and public IPv4 HTTPS for the first local model download. Traffic to private
networks and link-local addresses is excluded from the HTTPS rule. Add explicit
namespace/pod/port egress rules for in-cluster providers or Vault. Adjust DNS
rules for NodeLocal DNS and IPv6 rules for IPv6 clusters. Generic Kubernetes
NetworkPolicy cannot restrict internet egress by hostname. Worker Compose needs
HTTPS to resolve the pinned HTTP and state workers when a replacement pod starts,
even if the worker binaries are cached on the PVC. Keep the chart's HTTPS egress
rule when adding in-cluster egress rules: Helm replaces lists. Local embeddings
also need HTTPS when the model is first downloaded or changes.

`@iii-dev/helpers` is overridden to the same exact 0.25.1 version required by
the upstream package, keeping it aligned with `iii-sdk` and the engine image.
The dependency audit and runtime integration tests check this pinned set.
