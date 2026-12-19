---
"@beff/aula-cloud": patch
---

The sign-in at the issuer asks for the scope `offline_access`: without it, Cloudflare Access gives no refresh token, and an MCP client cannot sign in.
