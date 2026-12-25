# ADR 28: aula-cloud is the OAuth server of its MCP clients, and the issuer is only the sign-in

## Decision

aula-cloud is the OAuth authorization server of the MCP clients (Claude Code, claude.ai and others). The OIDC issuer of the company is only the sign-in.

| Part | Who does it |
| --- | --- |
| Client registration | aula-cloud: dynamic client registration at `/register`. |
| Client proof | PKCE with `S256`, for each client, also one with a secret. |
| Consent | aula-cloud: the person allows each client before the sign-in. |
| Sign-in | The issuer, with the one client of the app and its secret. Its redirect URI is `<app>/callback`. |
| Tokens for `/mcp` | aula-cloud: an access token of 1 hour and a refresh token. |

A person connects with the URL only:

```bash
claude mcp add --transport http aula-cloud https://videos.example.com/mcp
```

The web app has a cookie. Only the MCP clients use the tokens of aula-cloud.

## Before a person signs in

A request with no sign-in writes nothing to the database. The server seals what it must know again: it encrypts the data with a key that comes from the client secret, and only it can read or change it. The client or the browser keeps the sealed text.

| Step | Where its data is | How long it works |
| --- | --- | --- |
| A client registers | In its client id, sealed: the name, the redirect URIs, how it proves who it is, and the SHA-256 of its secret | Until the client secret of the app changes |
| The consent page | In the form of the page, sealed for a random cookie: what the client asks for | 10 minutes |
| The sign-in at the issuer for a client | In a cookie, sealed for the `state`: what the client asks for, the PKCE verifier and the nonce | 10 minutes |
| The sign-in at the issuer for the web app | In a cookie, sealed for the `state`: the page to go back to, the PKCE verifier and the nonce | 10 minutes |
| The person signed in | In the database: the consent, the sign-in and the grant | The consent: 20 minutes |

Each step needs a cookie of the browser that started it, and its answer deletes the cookie. A sealed text of one step does not open in another one. The name of the cookie comes from the handle or the `state` of its step, so two tabs of a browser can each do a sign-in at the same time.

A consent gives one complete sign-in. The row of the consent is written with the grant, and a second sign-in of the same consent is refused.

A registration has no end. A client cannot see that its id ended before it sends a person to `/authorize`, where the browser cannot go back to it.

A registration has at most 16 KiB, and its name and redirect URIs at most 2 KiB. The `state`, the scope and the redirect URI of a sign-in have about 2.5 KiB: a browser keeps no cookie over 4 KiB.

## A sign-in and its keys

The ID token of the issuer says who signed in: its subject, and the email of the person in the claim `email`. The server does not read the access token of the issuer. With no email, there is no sign-in: the pages and the [levels](65-two-access-levels.md) need it.

A sign-in is one row of the table `sign_ins`: a person, and the refresh token that the issuer gave for that person. A browser has one, and each MCP client has one. Each thing that gives access is a key of one sign-in.

One rule gives all access: **aula-cloud believes a yes of the issuer for one hour.** A request with a key gets its answer only when the last yes for its sign-in is less than one hour old. If not, the server first asks the issuer, with the refresh token. One function does this for each key: `Server::renew`.

So a person whom the issuer cut off has access for one hour at most, with each key.

| Key | Its own end | It also ends |
| --- | --- | --- |
| The cookie `aula-session` of the web app | 400 days: a browser keeps no cookie longer | At **Sign out**, and at a new sign-in in the same browser |
| The cookie `aula-media` of a video page | When the browser closes | With the sign-in of the page that gave it |
| The grant in the URL of the frame of a video page | 60 seconds, one use. After that, the cookie `aula-media` opens the frame | With the sign-in of its page |
| An access token of an MCP client | 1 hour | With its sign-in |
| A refresh token of an MCP client | None | When the client ends it, and when the same person signs in again with the same client |
| A git token of the tool `remote` | 1 hour | With the sign-in of the MCP client that asked for it |
| The path of a card in a chat | None | With the sign-in of its MCP client |

The delete of a sign-in ends all its keys. **Sign out** ends the sign-in of the browser. The MCP clients of the person stay signed in. A sign-in that nobody uses for 90 days ends.

### What the issuer answers

| The issuer | The sign-in | The request |
| --- | --- | --- |
| Gives new tokens | Stays. The server keeps the new refresh token and the email of the new ID token, when there is one | Gets its answer |
| Refuses the person | Is deleted | As with no key: a page goes to the sign-in, and a client signs in again |
| Is down or busy | Stays | `<issuer> is down: try again` |
| Refuses the app, or gives an ID token that is not valid | Stays | An error of the server |

Only an answer that is about the person ends a sign-in. The log has the cause of each other one.

| Answer of the token endpoint | What it is |
| --- | --- |
| 400 with the error `invalid_grant`, `interaction_required`, `login_required` or `consent_required` | A refusal of the person |
| New tokens with no ID token | A yes |
| New tokens with an ID token that is not valid, or that is of another person | A failure of the app: the log has the cause |
| A 5xx, a 429, the error `temporarily_unavailable` or `server_error`, or no answer in 20 seconds | Down |
| An answer that is not an OAuth answer, for example the page of a proxy | Down |
| Each other OAuth error, for example `invalid_client` | A refusal of the app: its settings are wrong |

### Many requests at the same time

The requests of one sign-in ask the issuer one time: an issuer can give a refresh token that works one time only. The first request asks, and the others wait and have its answer. The server has 64 locks, and the id of the sign-in selects one. After an answer that is no yes and no refusal, the server does not ask again for this sign-in for 5 seconds.

A request that goes away does not stop the question: the server keeps the new refresh token. No transaction of the database is open while the server waits for the issuer.

### A refresh token that comes again

Each refresh gives a new refresh token. Two clients never both keep a sign-in: one of them is a thief.

| The client sends | aula-cloud |
| --- | --- |
| The newest refresh token | Gives new tokens. |
| The one before it, less than one minute after its first use, and the new one was not used | Gives new tokens, and ends all the access tokens that the client had. This is a client that lost the answer. |
| Each other old one | Refuses, and ends the sign-in. The client signs in again. |

In the second case, the answer that was lost is old from then on. If someone did get it and uses its refresh token, the sign-in ends.

A code is the same: a second use ends the sign-in, also when the two uses come at the same time.

## Why

An MCP client can register with the URL alone. The company manages one confidential client at the issuer and retains control over sign-in and revocation. aula-cloud controls consent and the lifetime of the tokens it issues.

## Consequences

- The database has the sign-ins and their keys. It has only the SHA-256 of each secret, code and token of aula-cloud.
- The refresh token of the issuer is encrypted (AES-256-GCM-SIV), with a key that comes from the client secret (HKDF). The database and its backups do not have the secret. After a change of the secret, each person signs in again, and each MCP client registers again.
- The server has no list of the registered clients, and cannot end one registration. A client gets nothing with its registration alone: a person must allow it and sign in.
- The client of the app at the issuer is confidential (`OIDC_CLIENT_SECRET`), and has the refresh tokens on. With no refresh token, there is no sign-in: the server could not ask again.
- aula-cloud does not revoke a refresh token at the issuer: it deletes its only copy.
- When the server stops after the issuer gave a new refresh token and before the server wrote it, the server has the old one. An issuer that takes each one only one time then refuses it, and the person signs in again.
- The consent page is a page of the web app. It shows the name that the client registered and the host that gets the tokens.
