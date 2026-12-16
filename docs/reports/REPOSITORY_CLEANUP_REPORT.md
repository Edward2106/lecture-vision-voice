# Repository and README cleanup

Recorded 17 December 2026 after main `2ccb01e`. This is documentation and local housekeeping only: no features, inference, evaluation reruns or experimental-result changes.

## Decisions

| Item | Action and reason |
| --- | --- |
| CODE_OF_CONDUCT.md | Removed voluntary policy; no project license, CI or tooling requires it. Historical report references now link to its immutable prior commit. |
| .editorconfig | Removed optional editor preferences; no workflow references it. Existing web Prettier configuration remains, as do its default two-space/LF settings and language tooling. |
| AGENTS.md | Retained active project-specific engineering and Lovable history rules. |
| .env.example | Retained supported pipeline/Colab secret variable names and build/test environment names; no values or credentials. |
| CREDITS.md | Consolidated all component, font, media and AI-assistance attribution into the authored docs/THIRD_PARTY_LICENSES.md. |
| Root THIRD_PARTY_LICENSES.md | Moved its generated dependency inventory to docs/reports/DEPENDENCY_LICENSE_INVENTORY.md. Package tables and license notices are retained; relative credit links were repaired. It is a dated snapshot, not a regenerated SBOM. |
| Historical docs | Moved into docs/reports with a linked index. Earlier blocked/pending checkpoints are preserved as historical evidence. |
| debug.log | Removed ignored 90-byte Chromium DNS warning; it was not experimental evidence. |
| .pytest_cache | Removed disposable local cache; test runs can recreate it. It is ignored and hidden in Explorer. |
| lecturesight-src-d9ec1b7.zip | Moved to ignored runs/private-backups/source; SHA-256 unchanged: 24b8b5009ff4bbcddbc94b38ffd771997285426421ecbb0d24307a147d94ca09. |
| Existing recovery/output archives | Kept at their ignored run paths to preserve reproduction scripts and evidence. No research archive, runs directory, virtual environment or dependency tree was deleted. |
| VS Code settings | Created only an ignored workspace files.exclude list for .venv, .pytest_cache, runs and Python bytecode. No existing unrelated preferences were overwritten. |

The seven current guide pages are architecture.md, pipeline.md, schema.md, evaluation.md, accessibility.md, DEVELOPMENT_TIMELINE.md and THIRD_PARTY_LICENSES.md. Detailed import/deployment guidance and submission materials remain discoverable in the report archive. LICENSE and applicable NOTICE stay at the root; the existing copyright-holder placeholder remains unresolved.

## README

The English README now follows the requested overview/features/architecture/getting-started/structure/stack/evaluation/accessibility/history/license layout. It uses one compact Mermaid diagram, actual lockfile-aware commands and current links. It reports negative CS50 and Jaccard findings beside the graph improvement, separates model QA from comprehension and distinguishes the manual public demo from real private inference. Prototype, official-period and post-release dates remain explicit; no post-hackathon development is falsely claimed.

## Verification

- All local Markdown destinations and heading anchors checked, including the report archive; machine-local file links converted to repository-relative links.
- Mermaid README flowchart parsed successfully with the actual Mermaid parser.
- 39 moved documents/inventory files compared against their previous versions: numerical tokens unchanged outside link targets.
- web, pipeline, eval, tests and notebooks trees unchanged from the prior main; no public media, model weights or private research assets added.
- Python: 42 passed with existing FFmpeg; Vitest: 110 passed; TypeScript and Cloudflare production build passed.
- README's frozen-lockfile installation command checked 538 installs across 582 packages with no changes; pipeline build help confirms the documented copy-video option.
- Credentials remain excluded; ignore checks cover the source backup, virtual environment and local editor settings. Original commits and timestamps remain intact.

Local evidence is under ignored runs/github-release/cleanup-*. This cleanup does not require redeploying the unchanged web application. The authorized PR workflow preserves history and removes its remote branch only after merge. Public README rendering is checked after publication.

Remaining limitations are research/voice/media rights clearance, owner copyright-name confirmation, incomplete human reference review, unperformed learner/screen-reader studies and unverified physical mobile PWA installation. None is resolved by a documentation rewrite.
