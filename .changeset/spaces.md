---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula-cloud: an install has spaces. A space has its projects and its people, and each URL starts with its address.

**Before:** `https://videos.example.com/projects/finance`, `/v/<link id>`, `/mcp` and `/git/finance.git`. Everyone who signed in to the install saw each project.

**Now:** `https://videos.example.com/acme/projects/finance`, `/acme/v/<link id>`, `/acme/mcp` and `/acme/git/finance.git`. A person sees only the spaces in which they are.

- The setting `spaceManager` has the spaces, each with its `address`, its `name`, its `forcedAdminEmail` and its sign-in (`sso`). It takes the place of `oidcIssuerUrl`, `oidcClientId` and the environment variables `OIDC_CLIENT_SECRET` and `FORCED_ADMIN_EMAIL`. `sso.clientSecretVariable` names the variable with the secret.
- An admin is an admin of one space.
- Each person adds the MCP server again, with the URL of the space.
- This release needs a start with no data.
