# ADR 28: aula-cloud is the OAuth server of its MCP clients, and the issuer is only the sign-in

## Decision

aula-cloud is the OAuth authorization server of the MCP clients (Claude Code, claude.ai and others). The OIDC issuer of the company is only the sign-in.

| Part | Who does it |
| --- | --- |
| Client registration | aula-cloud: dynamic client registration at `/register`. |
| Client proof | PKCE with `S256`, for each client, also one with a secret. |
| Consent | aula-cloud: the person allows each client before the sign-in. |
| Sign-in | The issuer, with the one client of the app and its secret. Its redirect URI is `<app>/callback`. |
| Tokens for `/mcp` | aula-cloud: an access token of 1 hour and a refresh token. A grant lasts 30 days from the sign-in. |

A person connects with the URL only:

```bash
claude mcp add --transport http aula-cloud https://videos.example.com/mcp
```

The web app keeps its own sign-in at the issuer, with a session cookie. Only the MCP clients use the tokens of aula-cloud.

## Before a person signs in

A request with no sign-in writes nothing to the database. The server seals what it must know again: it encrypts the data with a key that comes from the client secret, and only it can read or change it. The client or the browser keeps the sealed text.

| Step | Where its data is | How long it works |
| --- | --- | --- |
| A client registers | In its client id, sealed: the name, the redirect URIs, how it proves who it is, and the SHA-256 of its secret | Until the client secret of the app changes |
| The consent page | In the form of the page, sealed for a random cookie: what the client asks for | 10 minutes |
| The sign-in at the issuer | In a cookie, sealed for the `state`: what the client asks for, and the PKCE verifier | 10 minutes |
| The person signed in | In the database: the consent and the grant | The consent: 20 minutes |

Each step needs a cookie of the browser that started it, and its answer deletes the cookie. A sealed text of one step does not open in another one.

A consent gives one complete sign-in. The row of the consent is written with the grant, and a second sign-in of the same consent is refused.

A registration has no end. A client cannot see that its id ended before it sends a person to `/authorize`, where the browser cannot go back to it.

A registration has at most 16 KiB, and its name and redirect URIs at most 2 KiB. The `state`, the scope and the redirect URI of a sign-in have about 2.5 KiB: a browser keeps no cookie over 4 KiB.

## The refresh

Each grant keeps the refresh token that the issuer gave at the sign-in. Each refresh of a token of aula-cloud first refreshes at the issuer, and keeps the new refresh token of the issuer.

| The issuer | aula-cloud |
| --- | --- |
| Gives new tokens for the app | Gives new tokens. |
| Refuses: the person left the policy, the session was revoked, or its refresh token expired | Refuses the refresh, and deletes the grant and its tokens. The client signs in again. |
| Is down (a 5xx or no answer) | Refuses this refresh as `temporarily_unavailable`, and keeps the grant. |

Two refreshes of the same grant do not run at the same time: an issuer can give a refresh token that works one time only. The server has 64 locks, and the id of the grant selects one: the refreshes of two grants rarely wait for each other. The issuer has 20 seconds to answer; then the refresh is refused as `temporarily_unavailable`, and the grant stays.

Thus a revocation at the issuer cuts a person off within one hour at most: the life of the last access token. aula-cloud can also revoke a grant itself: a refused refresh deletes it, and a client can revoke its tokens.

### A refresh token that comes again

Each refresh gives a new refresh token. Two clients never both keep a sign-in: one of them is a thief.

| The client sends | aula-cloud |
| --- | --- |
| The newest refresh token | Gives new tokens. |
| The one before it, less than one minute after its first use, and the new one was not used | Gives new tokens, and ends all the tokens that the grant had. This is a client that lost the answer. |
| Each other old one | Refuses, and deletes the grant and its tokens. The client signs in again. |

In the second case, the answer that was lost is old from then on. If someone did get it and uses its refresh token, the grant ends.

A code is the same: a second use ends the grant, also when the two uses come at the same time.

## Why

An MCP client can register with the URL alone. The company manages one confidential client at the issuer and retains control over sign-in and revocation. aula-cloud controls consent and the lifetime of the tokens it issues.

## Consequences

- The database has the grants and the tokens. It has only the SHA-256 of each secret, code and token of aula-cloud.
- The refresh token of the issuer is encrypted (AES-256-GCM-SIV), with a key that comes from the client secret (HKDF). The database and its backups do not have the secret. After a change of the secret, each MCP client registers and signs in again.
- The server has no list of the registered clients, and cannot end one registration. A client gets nothing with its registration alone: a person must allow it and sign in.
- The client of the app at the issuer is confidential (`OIDC_CLIENT_SECRET`), and has the refresh tokens on.
- The consent page is a page of the web app. It shows the name that the client registered and the host that gets the tokens.
