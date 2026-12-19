# Deploy and test aula-cloud on Cloudflare, with Cloudflare Access as the issuer

This page is for an agent. It deploys aula-cloud to a real Cloudflare account, with Cloudflare Zero Trust (Access for SaaS, OIDC) as the identity provider. Then it tests each path of the app from end to end. The agent does each step with the Cloudflare MCP server (`execute`, `search`), `wrangler`, `curl`, `git` and a browser that it drives. The [README](../README.md) tells what each setting and each path does.

## What a person must do

Cloudflare and Claude ask for a person at these steps only. Ask the person before the step, then continue.

| Step | Why the agent cannot do it |
| --- | --- |
| A billing profile with a payment method, and the consent to activate Workers Paid and R2 ([Before you start](#before-you-start)) | Cloudflare activates a paid plan only for an account with a payment method, and asks the person for the price. |
| The one-time PIN of each sign-in at Access ([Test the web app](#4-test-the-web-app), [Add the connector in Claude](#7-add-the-connector-in-claude)) | Access sends the PIN to the tester's email. |
| The claude.ai account ([Add the connector in Claude](#7-add-the-connector-in-claude)) | The connector is added in the tester's claude.ai session. |

## Values

Set these once. Each later step uses them.

| Name | Value |
| --- | --- |
| `ACCOUNT_ID` | The Cloudflare account. `whoami`, then `GET /accounts`. |
| `ZONE`, `ZONE_ID` | A zone of the account, for the two host names of the app. `GET /zones?account.id=<ACCOUNT_ID>`. |
| `APP_URL` | `https://videos.<ZONE>` |
| `MEDIA_URL` | `https://media.<ZONE>` |
| `TEAM` | The Zero Trust team domain: `auth_domain` of `GET /accounts/<ACCOUNT_ID>/access/organizations`, for example `acme.cloudflareaccess.com`. |
| `TESTER` | The email of the person who signs in. |
| `V` | The version of `@beff/aula-cloud` to test: `npm view @beff/aula-cloud version`. The repository of the test uses `@beff/aula` and `@beff/aula-cli` of the same version. |

## Before you start

| Need | Plan | Cost of this test |
| --- | --- | --- |
| Containers (the builds) | Workers Paid | Included: 25 GiB-hours of memory and 375 vCPU-minutes a month ([pricing](https://developers.cloudflare.com/containers/platform/pricing/)) |
| Workers, Durable Objects, Workflows | Workers Paid | Included ([pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workflows](https://developers.cloudflare.com/workflows/reference/pricing/)) |
| R2 (the uploads and the hosted files) | R2 subscription | Included: 10 GB-month ([pricing](https://developers.cloudflare.com/r2/pricing/)) |
| D1 | Workers Paid | Included |
| Artifacts (the git repositories) | All plans | Included: 10,000 operations and 1 GB on Workers Paid ([pricing](https://developers.cloudflare.com/artifacts/platform/pricing/)) |
| Access for SaaS | Zero Trust Free | Free for up to 50 users ([changelog](https://developers.cloudflare.com/changelog/product/cf/)) |

The test costs the $5 of one month of Workers Paid. All other use is in the included amounts.

1. Check the subscriptions: `GET /accounts/<ACCOUNT_ID>/subscriptions`. If Workers Paid or R2 is not there, activate it with `POST /accounts/<ACCOUNT_ID>/subscriptions`. The person gives the consent.
2. Check that the account has a Zero Trust organization (`GET /accounts/<ACCOUNT_ID>/access/organizations`). If not, activate Zero Trust Free (rate plan `teams_free`).
3. On this machine: Node 26, Git 2.32 or later, and a running Docker (`wrangler deploy` builds the image of the Container).
4. Make an account API token for `aula-cloud deploy` (`POST /accounts/<ACCOUNT_ID>/tokens`). Give it these permission groups (`GET /accounts/<ACCOUNT_ID>/tokens/permission_groups` gives their IDs): Workers Scripts Write, Workers R2 Storage Write, D1 Write, Workers Containers Write, Cloudchamber Write, Artifacts Write, Account Settings Read. This is `CLOUDFLARE_API_TOKEN`.

## 1. The Access for SaaS application

1. Find the One-time PIN login method: `GET /accounts/<ACCOUNT_ID>/access/identity_providers`, the one with `type: "onetimepin"`. If there is none, make it: `POST` the same path with `{ "name": "One-time PIN", "type": "onetimepin", "config": {} }`.
2. Make a policy that lets the tester in: `POST /accounts/<ACCOUNT_ID>/access/policies` with `{ "name": "aula-cloud test", "decision": "allow", "include": [{ "email": { "email": "<TESTER>" } }] }`.
3. Make the application: `POST /accounts/<ACCOUNT_ID>/access/apps` with this body.

```json
{
  "name": "aula-cloud test",
  "type": "saas",
  "app_launcher_visible": false,
  "allowed_idps": ["<the ID of the One-time PIN login method>"],
  "policies": [{ "id": "<the ID of the policy>", "precedence": 1 }],
  "saas_app": {
    "auth_type": "oidc",
    "redirect_uris": [
      "<APP_URL>/callback",
      "https://claude.ai/api/mcp/auth_callback",
      "https://claude.com/api/mcp/auth_callback"
    ],
    "grant_types": ["authorization_code_with_pkce", "refresh_tokens"],
    "allow_pkce_without_client_secret": true,
    "scopes": ["openid", "email", "profile"],
    "access_token_lifetime": "1h",
    "refresh_token_options": { "lifetime": "30d" }
  }
}
```

| Field | Why |
| --- | --- |
| `allow_pkce_without_client_secret` | aula-cloud and Claude's connector are public clients: they send PKCE, and no secret. |
| One client for the web app and for Claude | The issuer of Access for SaaS contains the client ID. aula-cloud trusts one issuer, so Claude must use the same client. |
| `access_token_lifetime` | The session of the web app lasts as long as its token. The default is `5m`. |
| `refresh_tokens` | Access requires `refresh_token_options` with it. Claude's connector uses the refresh token. |

Keep `saas_app.client_id` of the answer. Do not keep the client secret: nothing uses it.

| Setting of `.env` | Value |
| --- | --- |
| `OIDC_ISSUER` | `https://<TEAM>/cdn-cgi/access/sso/oidc/<client_id>` |
| `OIDC_CLIENT_ID` | `<client_id>` |

4. Check the discovery: `curl -s <OIDC_ISSUER>/.well-known/openid-configuration`. It must have `issuer` equal to `OIDC_ISSUER`, `jwks_uri`, `authorization_endpoint`, `token_endpoint`, and `none` in `token_endpoint_auth_methods`. It has no `end_session_endpoint`: **Sign out** of aula-cloud then ends only the session of the app.

## 2. The install

```bash
npx @beff/aula-cloud@<V> init videos-app --language en
cd videos-app
npm install
```

Write the values into `.env`: `APP_URL`, `MEDIA_URL`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Keep `AULA_LANGUAGE=en` and the `UPLOAD_SECRET` that `init` wrote.

```bash
export CLOUDFLARE_ACCOUNT_ID=<ACCOUNT_ID> CLOUDFLARE_API_TOKEN=<the token>
npx wrangler r2 bucket create aula-cloud-bundles
npx wrangler d1 create aula-cloud --update-config=false
npx aula-cloud deploy --dry-run
npx aula-cloud deploy
```

The last line of `deploy` is `deployed aula-cloud <V> at <APP_URL>`.

## 3. The two host names

Attach both host names to the Worker as Custom Domains: `PUT /accounts/<ACCOUNT_ID>/workers/domains`, one time for each.

```json
{ "hostname": "videos.<ZONE>", "service": "aula-cloud", "zone_id": "<ZONE_ID>" }
```

Check each: `curl -s -o /dev/null -w "%{http_code}\n" <APP_URL>/players/<V>/` gives `200`. The certificate of a new Custom Domain can take some minutes.

## 4. Test the web app

| Check | Command or action | Expected |
| --- | --- | --- |
| No session | `curl -si <APP_URL>/` | `302` to `/login?next=%2F` |
| The sign-in starts | `curl -si "<APP_URL>/login"` | `302` to `<OIDC_ISSUER>/authorization` with `code_challenge_method=S256` and `scope=openid` |
| Sign in | In the browser, open `<APP_URL>/`. Access asks for the email: give `<TESTER>`. The person gives the PIN. | The front page of aula-cloud, with `<TESTER>` as the user |
| The token | Read the cookie `aula-session` of `<APP_URL>` from the browser. Decode the middle part of the JWT (base64url). | `iss` is `OIDC_ISSUER`, `aud` contains `OIDC_CLIENT_ID`, `email` is `<TESTER>`, `exp - iat` is `3600` |
| Create a repository | On the front page, create the repository `smoke`. | The page of `smoke` |

Keep the value of `aula-session`: it is `TOKEN` in the next steps. If the cookie is not a JWT, or one check of the token fails, stop and report the decoded token.

## 5. Test the MCP server

```bash
curl -s <APP_URL>/.well-known/oauth-protected-resource
curl -si -X POST <APP_URL>/mcp -H 'Content-Type: application/json' -d '{}'
curl -s -X POST <APP_URL>/mcp -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list","arguments":{}}}'
```

| Check | Expected |
| --- | --- |
| The metadata | `resource` is `APP_URL`, `authorization_servers` is `[OIDC_ISSUER]`, `scopes_supported` is `["openid"]` |
| No token | `401`, with `WWW-Authenticate: Bearer resource_metadata="<APP_URL>/.well-known/oauth-protected-resource"` |
| `list` with `TOKEN` | `200`, and the text names the repository `smoke` |

## 6. Test an upload, a push, a build and a publish

The video of the test is the fixture `two-columns` of the release `v<V>` of this repository, with the example kit:

```bash
mkdir smoke && cd smoke
git -C <this repository> archive "v<V>" fixtures/two-columns examples/example-kit | tar -x
mv fixtures/two-columns two-columns && mv examples/example-kit example-kit && rm -r fixtures examples
```

Then write the root, as `testRepository` of `packages/web-tests/tests/cloud.spec.ts` does:

| File | Contents |
| --- | --- |
| `aula.json` | `{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }` |
| `theme.ts` | `const theme = {};` and `export default theme;` |
| `index.ts` | `import video from "./two-columns/index.ts";` and `export default video;` |
| `package.json` | `"type": "module"`, and the dependencies `@beff/aula` `<V>`, `@beff/aula-cli` `<V>` and `example-kit` `file:example-kit` |
| `example-kit/package.json` | Replace `workspace:*` with `<V>`. |
| `.gitignore` | `node_modules/` |

```bash
npm install --no-audit --no-fund
npx aula check && npx aula site out
```

| Step | Command or MCP call | Expected |
| --- | --- | --- |
| Upload | `tools/call` `upload` with `TOKEN`, then the `tar … \| curl …` line of its answer | A link `<APP_URL>/v/<id>/`. In the browser, the link plays the video. |
| Remote | `tools/call` `remote` with `{ "repository": "smoke" }` | A git URL `<APP_URL>/git/smoke.git` with a token |
| Push a branch | `git init -b first && git add -A && git commit -m smoke && git push <the git URL> first` | The push passes. |
| `main` is protected | `git push <the git URL> first:main` | `! [remote rejected] … (main is protected: push a branch, then publish)` |
| Build | `tools/call` `list` again, until the branch `first` has no `building` (a build takes some minutes) | A preview link `<APP_URL>/r/smoke/@<commit>/two-columns/`. In the browser, it plays. |
| Publish | `tools/call` `publish` with `{ "repository": "smoke", "commit": "<commit>" }` | The published link `<APP_URL>/r/smoke/two-columns/`. In the browser, it plays. |
| The web app | Open `<APP_URL>/`. | The repository `smoke` shows the video `Two Columns` of `main`. |
| Sign out | Select **Sign out**. Then open `<APP_URL>/`. | The page `<APP_URL>/signed-out`: "You signed out of aula-cloud". Then `/` sends the browser to `/login`. Access keeps its own session, so it signs the browser in again with no PIN. |

## 7. Add the connector in Claude

1. In claude.ai, open **Settings**, then **Connectors**, then **Add custom connector**.
2. Name: `aula-cloud test`. URL: `<APP_URL>/mcp`. Under **Advanced settings**, OAuth Client ID: `OIDC_CLIENT_ID`. Leave the client secret empty.
3. Select **Connect**. Access asks for the email and the PIN. The browser goes back to claude.ai, and the connector shows as connected.
4. In a new chat, with the connector on, ask: "List the repositories of aula-cloud test, then show the published video of smoke."

| Check | Expected |
| --- | --- |
| The tool `list` | Claude calls it, and its answer names `smoke` and its published link. |
| The tool `show` | The chat shows a card of `two-columns`, with `published`. **Open the video** plays it in a new tab. |

If Claude refuses the issuer before the Access page opens, report the error of claude.ai: the discovery of Access has no `code_challenge_methods_supported`, and the [MCP specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization#authorization-code-protection) tells a client to refuse such an issuer.

## 8. Clean up

| What | How |
| --- | --- |
| The connector | Remove it in claude.ai. |
| The repository `smoke` | On its page of the web app, delete it. |
| The Custom Domains | `GET /accounts/<ACCOUNT_ID>/workers/domains`, then `DELETE` each of the Worker. |
| The Worker, its Durable Objects and Container | `npx wrangler delete --name aula-cloud` |
| The images of the Container | `npx wrangler containers images list`, then `npx wrangler containers images delete` for each of aula-cloud. |
| D1 | `npx wrangler d1 delete aula-cloud -y` |
| R2 | Delete each object of `aula-cloud-bundles` (`GET`, then `DELETE /accounts/<ACCOUNT_ID>/r2/buckets/aula-cloud-bundles/objects/<key>`), then `npx wrangler r2 bucket delete aula-cloud-bundles`. |
| Access | `DELETE` the application, then the policy. |
| The API token | `DELETE /accounts/<ACCOUNT_ID>/tokens/<id>` |

## Report

Give a table of each check of steps 4 to 7: passed or failed, and for a failure, the command and its answer.
