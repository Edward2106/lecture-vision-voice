# Security Policy

## Architectural Security Boundaries

LectureSight is designed with a minimal attack surface:

- **No user accounts, authentication, or backend database.**
- **No runtime AI calls, telemetry, or secrets** in the web application (`web/`).
- **Strict pack path confinement:** Pack asset paths in `manifest.json` (`web/src/lib/packs.ts`) reject absolute URLs, protocol-relative URLs, `..` traversal segments, backslashes, query strings, fragments, and percent-encoded traversal sequences so every pack asset stays confined within `/packs/<id>/`.
- **Untrusted input validation:** All fetched JSON (`index.json`, `manifest.json`, `evidence.json`), WebVTT captions (`captions.vtt`), and browser `localStorage` values are parsed defensively without `eval` or unsanitized HTML injection.
- **Local-only speech synthesis:** Fallback Web Speech voices require `voice.localService === true` so user-edited descriptions are not sent to external cloud speech endpoints.

## Supported Versions

| Version / Branch | Supported |
| --- | --- |
| Latest `main` / hackathon release (`0.1.x`) | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities (such as path traversal bypasses, cross-site scripting via malformed pack files or WebVTT cues, service-worker cache poisoning, or unintended external network requests).

Instead, report vulnerabilities privately:

- **Email:** **[INSERT SECURITY CONTACT EMAIL]**
- **GitHub Private Vulnerability Reporting:** If enabled on this repository, use the **Security → Report a vulnerability** tab on GitHub.

### What to Include

1. A clear description of the vulnerability and affected file(s) or route(s).
2. Minimal reproduction steps (for example, a sample malformed `manifest.json` or `captions.vtt` payload).
3. Potential impact on users (such as arbitrary script execution, origin escape, or unexpected third-party requests).

We aim to acknowledge reports within **7 days** and coordinate disclosure once a fix is verified.

## Release preparation, 16 December 2026

A limited credential-pattern scan of the working tree and 39 reachable Git commits returned zero matches on 16 December 2026. This scope excludes external accounts and ignored private research data. See runs/final-release/scan.json locally.
