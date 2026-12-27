# ADR 28: aula-cloud is the OAuth server of its MCP clients, and the issuer is only the sign-in

An MCP client, for example Claude Code, connects with the URL of the MCP server of a [organization](77-a-organization-names-its-provider.md) only: `<app>/<org>/mcp`.

Each organization is an OAuth server for its MCP server, with the issuer `<app>/<org>`. A client signs in to one organization, and its tokens work only there. A client finds the server from the answer of `/mcp`, and the two documents have the organization at the end of their path (RFC 9728 and RFC 8414).

- aula-cloud registers the MCP clients, asks the person for the consent, and gives the tokens for the MCP server of the organization.
- Each client uses PKCE, also one with a secret.
- The ID token of the issuer says who signed in. With no email in it, there is no sign-in.

## Before a person signs in

**A request with no sign-in writes nothing to the database.** The server encrypts what it must know again, and the client or the browser keeps this sealed text.

- A sealed text of one step does not open in another one. Each step needs a cookie of the browser that started it.
- The registration of a client is in its client id, and has no end. The server has no list of the clients and cannot end one registration. A registration alone opens nothing.

## A sign-in and its keys

A sign-in is one row: a person, and the refresh token that the issuer gave for that person. A browser has one, and each MCP client has one. Each thing that gives access is a key of one sign-in, and ends with it:

| Key | Its own end |
| --- | --- |
| The cookie of the web app | **Sign out**, or a new sign-in in that browser |
| An access token of an MCP client | One hour |
| A refresh token of an MCP client | The client ends it, or the person signs in again with that client |
| A git token | One hour |
| The path of a card in a chat | None |

**aula-cloud believes a yes of the issuer for one hour.** For a request after that, the server first asks the issuer again. So a person whom the issuer cut off has access for one hour at most. `Server::renew` is the only function that decides this, for each key.

- **Only an answer about the person ends a sign-in.** An issuer that is down, or that refuses the app, ends none: the request gets an error.
- **The requests of one sign-in ask the issuer one time**: an issuer can give a refresh token that works one time only.
- With no refresh token from the issuer, there is no sign-in, because the server could not ask again.

### A token that comes again

Each refresh gives an MCP client a new refresh token. Two clients never both keep a sign-in, because one of them is a thief. So an old refresh token, or a code that is used again, ends the sign-in.

There is one exception. A client that lost the answer can send the token before the newest one again, for one minute, when nobody used the newest one.

## What the database has

- The SHA-256 of each secret, code and token of aula-cloud, never the value.
- The refresh token of the issuer, encrypted with a key from `TOKEN_SIGNING_SECRET`. After a change of the secret, each person signs in again, and each MCP client connects again.
