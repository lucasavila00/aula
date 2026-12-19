---
"@beff/aula-cloud": patch
---

aula-cloud is the OAuth server of its MCP clients (ADR 28), and the OIDC issuer is only the sign-in. A person connects with the URL only (`claude mcp add --transport http aula-cloud <APP_URL>/mcp`, or a custom connector in claude.ai), with no client ID or callback port. A client gets an access token of 1 hour and a refresh token for 30 days. Each refresh first refreshes at the issuer: when the issuer refuses, the client must sign in again.

To upgrade an install: give the client of the app at the issuer a secret, and set it as `OIDC_CLIENT_SECRET` in `.env`. Its only redirect URI is `<APP_URL>/callback`; remove the redirect URIs of claude.ai, claude.com and localhost. The API token needs Workers KV Storage Write: `deploy` makes the KV namespace of the tokens. Then connect each MCP client again.
