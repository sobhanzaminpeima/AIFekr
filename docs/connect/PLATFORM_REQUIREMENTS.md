# Platform requirements (retrieved 2026-12-03)
Sources: developers.openai.com/plugins/{build/mcp-server, build/auth, build/plugins, deploy/submission, plugin-guidelines}.
Pages were partially truncated when fetched; items marked (verify) must be re-checked on the live page.

- Streamable HTTP, public stable HTTPS. ✓ planned at aifekr.com/api/connect/mcp.
- Tool fields name/title/description/inputSchema/annotations with explicit booleans. ✓
- Protected-resource metadata + WWW-Authenticate `resource_metadata`. ✓
- AS metadata incl. `code_challenge_methods_supported:["S256"]`, `authorization_response_iss_parameter_supported:true`, iss on every redirect. ✓
- Client: CIMD preferred, DCR fallback. DCR implemented; CIMD (verify need).
- Redirects: `https://chatgpt.com/connector_platform_oauth_redirect` and `/connector/oauth/{id}`. ✓ allowlisted.
- `resource` param → token `aud`. ✓
- Per-tool `securitySchemes` (location verify: emitted both top-level and in `_meta`).
- Workspace domain checks need `openid`/`email` + UserInfo (verify whether required for public listing) — not implemented.
- Package: plugin.json, mcp.json, skills, assets; no hooks/apps; no headers; no clientSecret. ✓ validated by script.
- Listing: displayName/shortDescription ≤30, 5 positive + 3 negative test cases, demo video URL, countries. Demo video + countries: owner.
- Domain challenge `/.well-known/openai-apps-challenge` with portal token: not created (token unknown).
- Guidelines: no digital goods/credits sales, no upsell, privacy policy, restricted data excluded. ✓ by design.
