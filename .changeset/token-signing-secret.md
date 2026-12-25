---
"@beff/aula-cli": patch
---

aula-cloud: the frontend server makes the keys of the sign-ins, the MCP clients and the cards from the new environment variable `TOKEN_SIGNING_SECRET`. It is necessary, with 32 characters or more: make it with `openssl rand -base64 32`. `OIDC_CLIENT_SECRET` is only for the sign-in provider, so a new one signs nobody out.
