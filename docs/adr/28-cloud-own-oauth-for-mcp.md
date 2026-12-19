# ADR 28: aula-cloud is the OAuth server of its MCP clients, and the issuer is only the sign-in

## Decision

aula-cloud is the OAuth authorization server of the MCP clients (Claude Code, claude.ai and others). The OIDC issuer of the company (Cloudflare Access in production) is only the sign-in. This is the pattern of Cloudflare for an MCP server behind Access, with `@cloudflare/workers-oauth-provider`.

| Part | Who does it |
| --- | --- |
| Client registration | aula-cloud: dynamic client registration at `/register`. |
| Consent | aula-cloud: the person allows each client before the sign-in. |
| Sign-in | The issuer, with the one client of the app and its secret. Its redirect URI is `<APP_URL>/callback`. |
| Tokens for `/mcp` | aula-cloud: an access token of 1 hour and a refresh token. A grant lasts 30 days from the sign-in. |

A person connects with the URL only:

```bash
claude mcp add --transport http aula-cloud https://videos.example.com/mcp
```

The web app keeps its own sign-in at the issuer, with a session cookie. Only the MCP clients use the tokens of aula-cloud.

## The refresh

Each grant keeps the refresh token that the issuer gave at the sign-in. Each refresh of a token of aula-cloud first refreshes at the issuer, and keeps the new refresh token of the issuer.

| The issuer | aula-cloud |
| --- | --- |
| Gives new tokens for the app | Gives new tokens. |
| Refuses: the person left the policy, the session was revoked, or its refresh token expired | Refuses the refresh, and deletes the grant and its tokens. The client signs in again. |
| Is down (5xx) | Refuses this refresh as `temporarily_unavailable`, and keeps the grant. |

Thus a revocation at the issuer cuts a person off within one hour at most: the life of the last access token. aula-cloud can also revoke a grant itself: a refused refresh deletes it, and a client can revoke its tokens.

## Why

- Cloudflare Access has no dynamic client registration. Each person had to give a client ID and a callback port, and the Access app needed the redirect URI of each client.
- With Access as the authorization server, Claude Code kept no refresh token: the connection needed a new sign-in every hour.
- With its own tokens, aula-cloud chooses their lives, and each MCP client works with the URL only.
- The refresh at the issuer keeps the issuer as the one place that decides who can sign in.

## Consequences

- An install has a KV namespace (`OAUTH_KV`) for the clients, grants and tokens. It also keeps the email of each git write token of `remote` and the media grants. The first `wrangler deploy` makes it.
- The client of the app at the issuer is confidential (`OIDC_CLIENT_SECRET`), and has the refresh tokens on.
- The consent page is a page of the web app. It shows the name that the client registered and the host that gets the tokens.
