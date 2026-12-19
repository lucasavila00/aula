---
"@beff/aula-cloud": patch
---

aula-cloud works with an OIDC issuer that sets no custom audience, such as Cloudflare Access for SaaS: a token whose audience is `OIDC_CLIENT_ID` is valid, as one whose audience is `APP_URL`. The metadata of the MCP server names the scope `openid`, which such an issuer requires. With an issuer that has no `end_session_endpoint`, **Sign out** shows `/signed-out` and does not sign the browser in again. `docs/testing-cf.md` deploys and tests aula-cloud on Cloudflare with Access.
