---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula-cloud: organizations own the projects. Each URL of a project starts with the address of its organization.

**Before:** `https://videos.example.com/projects/finance`, `/v/<link id>` and `/git/finance.git`. Everyone who signed in to the install saw each project.

**Now:** `https://videos.example.com/acme/projects/finance`, `/acme/v/<link id>` and `/acme/git/finance.git`. A person sees only the private projects of the organizations of which they are a member. The URL of the MCP server is the same, `/mcp`, and each tool takes the address with the organization: `acme/finance`.

- The page `/` shows **Your organizations**. An admin can rename an organization, and each old address continues to work.
- Three new settings: `seedOrg` (an organization that the server makes, with its admin), `autoJoinOrg` (the organization that each person joins) and `canCreateOrgs` (whether people can make organizations). `seedOrg.adminEmail` takes the place of the environment variable `FORCED_ADMIN_EMAIL`.
- An admin is an admin of one organization.
- This release needs a start with no data.
