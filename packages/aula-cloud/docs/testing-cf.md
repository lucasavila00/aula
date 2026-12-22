# Deploy and test aula-cloud on Cloudflare, with Cloudflare Access as the issuer

This page is for an agent. It deploys aula-cloud to a real Cloudflare account, with Cloudflare Zero Trust (Access for SaaS, OIDC) as the identity provider. Then it tests each path of the app from end to end. The agent does each step with the Cloudflare MCP server (`execute`, `search`), `wrangler`, `curl`, `git` and a browser that it drives. [OPERATING.md](../OPERATING.md) tells what each setting does. This page links to it for the shared steps.

## Prerequisites

A claude.ai account, and a Cloudflare account with 2FA, Workers Paid, R2 and Zero Trust, a payment method and a zone.

The sign-in at Access is the one step with a person. Use a login method that the account has, for example Google or GitHub, where the tester's browser is signed in. If the account has none, use One-time PIN: the person types the code from the email one time, and Access keeps its session for the later sign-ins.

## Values

Set these once. Each later step uses them.

| Name              | Value                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ACCOUNT_ID`      | The Cloudflare account. `whoami`, then `GET /accounts`.                                                                                                                |
| `ZONE`, `ZONE_ID` | A zone of the account, for the two host names of the app. `GET /zones?account.id=<ACCOUNT_ID>`.                                                                        |
| `APP_URL`         | `https://videos.<ZONE>`                                                                                                                                                |
| `MEDIA_URL`       | `https://media.<ZONE>`                                                                                                                                                 |
| `TEAM`            | The Zero Trust team domain: `auth_domain` of `GET /accounts/<ACCOUNT_ID>/access/organizations`, for example `acme.cloudflareaccess.com`.                               |
| `TESTER`          | The email of the person who signs in.                                                                                                                                  |
| `V`               | The version of `@beff/aula-cloud` to test: `npm view @beff/aula-cloud version`. The repository of the test uses `@beff/aula` and `@beff/aula-cli` of the same version. |

## Before you start

| Need                                    | Plan            | Cost of this test                                                                                                                                              |
| --------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Containers (the builds)                 | Workers Paid    | Included: 25 GiB-hours of memory and 375 vCPU-minutes a month ([pricing](https://developers.cloudflare.com/containers/platform/pricing/))                      |
| Workers, Durable Objects, Workflows, D1 | Workers Paid    | Included ([pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workflows](https://developers.cloudflare.com/workflows/reference/pricing/)) |
| R2 (the sites and the CDN files)       | R2              | Included: 10 GB-month ([pricing](https://developers.cloudflare.com/r2/pricing/))                                                                               |
| Artifacts (the git repositories)        | All plans       | Included: 10,000 operations and 1 GB on Workers Paid ([pricing](https://developers.cloudflare.com/artifacts/platform/pricing/))                                |
| Access for SaaS                         | Zero Trust Free | Free for up to 50 users ([changelog](https://developers.cloudflare.com/changelog/product/cf/))                                                                 |

The test uses only the included amounts.

1. On this machine: Node 26, Git 2.32 or later, and a running Docker (`wrangler deploy` builds the image of the Container).
2. Make an account API token for `wrangler deploy` (`POST /accounts/<ACCOUNT_ID>/tokens`). Give it these permission groups (`GET /accounts/<ACCOUNT_ID>/tokens/permission_groups` gives their IDs): Workers Scripts Write, Workers R2 Storage Write, Workers KV Storage Write, D1 Write, Workers Containers Write, Cloudchamber Write, Artifacts Write, Account Settings Read, and on `ZONE_ID`: Workers Routes Write, Zone Read. This is `CLOUDFLARE_API_TOKEN`.

## 1. The Access for SaaS application

1. Find the login method: `GET /accounts/<ACCOUNT_ID>/access/identity_providers`. Take one that the tester's browser is signed in to; else the one with `type: "onetimepin"`. If there is none, make it: `POST` the same path with `{ "name": "One-time PIN", "type": "onetimepin", "config": {} }`.
2. Make a policy that lets the tester in: `POST /accounts/<ACCOUNT_ID>/access/policies` with `{ "name": "aula-cloud test", "decision": "allow", "include": [{ "email": { "email": "<TESTER>" } }] }`.
3. Make the application as [Cloudflare Access](../OPERATING.md#cloudflare-access) of OPERATING.md tells, with the name `aula-cloud test`, this policy, `"app_launcher_visible": false` and `"allowed_idps": ["<the ID of the login method>"]`. Keep `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`.
4. Check the discovery: `curl -s <OIDC_ISSUER>/.well-known/openid-configuration`. It must have `issuer` equal to `OIDC_ISSUER`, `jwks_uri`, `authorization_endpoint`, and `token_endpoint`.

## 2. The install

Do steps 1 and 2 of [The first install](../OPERATING.md#the-first-install) of OPERATING.md, and then [Deploy from a computer](../OPERATING.md#deploy-from-a-computer), in a folder `videos-app`, with `@beff/aula-cloud@<V>` in place of `@latest`, the values above, `"language": "en"` and the token of [Before you start](#before-you-start).

| Check                                                                                                                                              | Expected                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| The output of the commands                                                                                                                         | They made the D1 database, its tables and the R2 bucket, and `wrangler deploy` lists the hosts of `APP_URL` and `MEDIA_URL` as custom domains. |
| `curl -s -o /dev/null -w "%{http_code}\n" <MEDIA_URL>/aula-npm/0.0.0/` | `404`: R2 has no player of this version. The certificate of a new custom domain can take some minutes.                    |
| [Check a deploy](../OPERATING.md#check-a-deploy) of OPERATING.md                                                                                   | Each result as it shows.                                                                                       |

## 3. Test the web app

| Check               | Command or action                                                                                              | Expected                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| No session          | `curl -si <APP_URL>/`                                                                                          | `302` to `/login?next=%2F`                                                                            |
| The sign-in starts  | `curl -si "<APP_URL>/login"`                                                                                   | `302` to `<OIDC_ISSUER>/authorization` with `code_challenge_method=S256` and `scope=openid`           |
| Sign in             | In the browser, open `<APP_URL>/`, and sign in at Access as `<TESTER>`.                                        | The home page of aula-cloud, with `<TESTER>` as the user                                             |
| The token           | Read the cookie `aula-session` of `<APP_URL>` from the browser. Decode the middle part of the JWT (base64url). | `iss` is `OIDC_ISSUER`, `client_id` is `OIDC_CLIENT_ID`, `email` is `<TESTER>`, `exp - iat` is `3600` |
| Create a repository | On the home page, create the project `smoke` with **New project**.                                                              | The page of `smoke`                                                                                   |

If the cookie is not a JWT, or one check of the token fails, stop and report the decoded token.

## 4. Test the MCP server

The app is the OAuth server of the MCP clients. Get a token of the app as a client does: register, sign in in the browser, and take the token of the code.

```bash
curl -s <APP_URL>/.well-known/oauth-protected-resource/mcp
curl -s <APP_URL>/.well-known/oauth-authorization-server
curl -si -X POST <APP_URL>/mcp -H 'Content-Type: application/json' -d '{}'
curl -s -X POST <APP_URL>/register -H 'Content-Type: application/json' \
  -d '{"client_name":"smoke","redirect_uris":["http://127.0.0.1:9/callback"],"token_endpoint_auth_method":"none"}'
```

| Check                 | Expected                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| The resource metadata | `resource` is `<APP_URL>/mcp`, `authorization_servers` is `["<APP_URL>"]`                                                                 |
| The server metadata   | `authorization_endpoint` is `<APP_URL>/authorize`, `token_endpoint` is `<APP_URL>/token`, `registration_endpoint` is `<APP_URL>/register` |
| No token              | `401`, with `resource_metadata="<APP_URL>/.well-known/oauth-protected-resource/mcp"` in `WWW-Authenticate`                                |
| Register              | `201`, with a `client_id`                                                                                                                 |

Then, with a PKCE verifier and its S256 challenge:

| Step             | Command or action                                                                                                                                                                                                 | Expected                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in          | In the browser, open `<APP_URL>/authorize?response_type=code&client_id=<client_id>&redirect_uri=http://127.0.0.1:9/callback&code_challenge=<challenge>&code_challenge_method=S256&state=smoke`. Select **Allow**. | Access signs the tester in. The browser goes to `http://127.0.0.1:9/callback?code=…&state=smoke` (the page does not load: take the code from the address). |
| Token            | `POST <APP_URL>/token` with `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id` and `code_verifier`                                                                                              | `access_token`, `refresh_token`, `expires_in` `3600`. The access token is `TOKEN` in the next steps.                                                       |
| `list`           | `tools/call` `list` with `TOKEN` (below)                                                                                                                                                                          | `200`, and the text names the repository `smoke`                                                                                                           |
| Refresh          | `POST <APP_URL>/token` with `grant_type=refresh_token`, `refresh_token` and `client_id`                                                                                                                           | A new `access_token` and `refresh_token`. `list` with the new access token gives `200`.                                                                    |
| Revoke at Access | `POST /accounts/<ACCOUNT_ID>/access/organizations/revoke_user` with `{ "email": "<TESTER>" }`, then refresh again with the new refresh token                                                                      | `400`, `invalid_grant`                                                                                                                                     |

```bash
curl -s -X POST <APP_URL>/mcp -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list","arguments":{}}}'
```

Sign in again as above for the next steps.

## 5. Test a push, a build and a publish

The video of the test is the fixture `two-columns` of the release `v<V>` of this repository, with the example kit:

```bash
mkdir smoke && cd smoke
git -C <this repository> archive "v<V>" fixtures/two-columns examples/example-kit | tar -x
mv fixtures/two-columns two-columns && mv examples/example-kit example-kit && rm -r fixtures examples
```

Then write the root, as `testRepository` of `packages/web-tests/tests/cloud.spec.ts` does:

| File                       | Contents                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `aula.json`                | `{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }`                                                     |
| `theme.ts`                 | `const theme = {};` and `export default theme;`                                                                          |
| `index.ts`                 | `import video from "./two-columns/index.ts";` and `export default video;`                                                |
| `package.json`             | `"type": "module"`, and the dependencies `@beff/aula` `<V>`, `@beff/aula-cli` `<V>` and `example-kit` `file:example-kit` |
| `example-kit/package.json` | Replace `workspace:*` with `<V>`.                                                                                        |
| `.gitignore`               | `node_modules/`                                                                                                          |

```bash
npm install --no-audit --no-fund
npx aula check
```

| Step                | Command or MCP call                                                                                                                                                   | Expected                                                                                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Remote              | `tools/call` `remote` with `{ "repository": "smoke" }`                                                                                                                | The plain git URL `<APP_URL>/git/smoke.git`, and a `git clone` command with `-c http.<APP_URL>/git/.extraHeader="Authorization: Bearer <token>"`                                             |
| Push a branch       | `git init -b first && git add -A && git commit -m smoke && git -c http.<APP_URL>/git/.extraHeader="Authorization: Bearer <token>" push <APP_URL>/git/smoke.git first` | The push passes.                                                                                                                                                                             |
| `main` is protected | `git -c http.<APP_URL>/git/.extraHeader="Authorization: Bearer <token>" push <APP_URL>/git/smoke.git first:main`                                                      | `! [remote rejected] … (main is protected: push a branch, then publish)`                                                                                                                     |
| Build               | `tools/call` `list` again, until the branch `first` has no `building` (a build takes some minutes)                                                                    | A preview link `<APP_URL>/r/smoke/@<commit>/two-columns/`. In the browser, it plays.                                                                                                         |
| Publish             | `tools/call` `publish` with `{ "repository": "smoke", "commit": "<commit>" }`                                                                                         | The published link `<APP_URL>/r/smoke/two-columns/`. In the browser, it plays.                                                                                                               |
| The web app         | Open `<APP_URL>/`.                                                                                                                                                    | The repository `smoke` shows the video `Two Columns` of `main`.                                                                                                                              |
| Sign out            | Select **Sign out**. Then open `<APP_URL>/`.                                                                                                                          | The page `<APP_URL>/signed-out`: "You signed out of aula-cloud". Then `/` sends the browser to `/login`. Access keeps its own session, so it signs the browser in again with no new sign-in. |

## 6. Add the connector in Claude

1. In claude.ai, open **Settings**, then **Connectors**, then **Add custom connector**.
2. Name: `aula-cloud test`. URL: `<APP_URL>/mcp`. Leave **Advanced settings** empty.
3. Select **Connect**. The app asks to allow Claude: select **Allow**. Access signs the tester in, and the browser goes back to claude.ai. The connector shows as connected.
4. In a new chat, with the connector on, ask: "List the repositories of aula-cloud test, then show the published video of smoke."

| Check           | Expected                                                                                                                                                                                                                                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The tool `list` | Claude calls it, and its answer names `smoke` and its published link.                                                                                                                                                                                                                                                |
| The tool `show` | The chat shows a card with the title `Two Columns`, `smoke · published`, **Play** and **Open in the app**. A click on **Play**, then on the play button of the player, plays the video in the card with its voice and captions. A click on the link plays it in a new tab. The card has no **Publish** button. |

## 7. Clean up

| What                                          | How                                                                                                                                                                                                                               |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The connector                                 | Remove it in claude.ai.                                                                                                                                                                                                           |
| The repository `smoke`                        | On its page of the web app, archive it. To delete it for good, follow [Archive a repository](../OPERATING.md#archive-a-repository).                                                                                               |
| The Custom Domains                            | `GET /accounts/<ACCOUNT_ID>/workers/domains`, then `DELETE` each of the Worker.                                                                                                                                                   |
| The Worker, its Durable Objects and Container | `npx wrangler delete --name aula-cloud`                                                                                                                                                                                           |
| The images of the Container                   | `npx wrangler containers images list`, then `npx wrangler containers images delete` for each of aula-cloud.                                                                                                                       |
| D1                                            | `npx wrangler d1 delete aula-cloud-db -y`                                                                                                                                                                                         |
| R2                                            | `npx wrangler r2 bucket list` names the bucket that the deploy made.   Delete each of its objects (`GET`, then `DELETE /accounts/<ACCOUNT_ID>/r2/buckets/<name>/objects/<key>`), then `npx wrangler r2 bucket delete <name>`. |
| Access                                        | `DELETE` the application, then the policy.                                                                                                                                                                                        |
| The API token                                 | `DELETE /accounts/<ACCOUNT_ID>/tokens/<id>`                                                                                                                                                                                       |

## Report

Give a table of each check of steps 3 to 6: passed or failed, and for a failure, the command and its answer.
