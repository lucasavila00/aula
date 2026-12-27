# ADR 77: An organization has its projects and its people, and names its provider

An install of aula-cloud has one or more organizations. Each URL starts with the address of its organization: `<app>/acme/projects/finance`. [The install page](../cloud/install.md#the-spaces) has the settings.

## The rules

1. **Each project is in one organization, and never changes it. A person can be in many organizations, with one account.** The table [`members`](../contracts/stored-data.md#members) says who is in an organization, and at which level.
2. **Two questions, two parts of the code.** Authentication: who has a sign-in with this provider? Authorization: what is this account in this organization? Only the guard of the routes asks the two, always in this order.
3. **Each organization names one provider. Only a sign-in with that provider opens the organization.** The row in `members` alone never opens it. A provider is an issuer and a client of it.
4. **A person reaches only what is in the organizations of which they are a member**: in the web app, in MCP, in git and in the search. For all the rest, the answer is the one of a thing that does not exist.
5. **An admin is an admin of their organization.** No level is above the organizations. The person who writes the settings file runs the install.

## The manager of the organizations

`OrgManager` (`crates/aula-cloud-bff/src/orgs.rs`) gives the organizations, and the level of an account in one of them. It knows no cookie, no token and no request.

`StaticOrgManager` is the only one now: the settings file has the organizations, and each person with a sign-in of the provider of an organization is a member. Another manager can keep the organizations in the database and decide who is a member. The tables, the URLs and the guard stay the same.

## Nothing has two owners

- In an organization, an address is of one project, and a `linkId` is of one project. A primary key with the organization guarantees it, not a check before the write. Two organizations can have the same address or `linkId`: their links are different.
- A table that has a project and an organization has one foreign key on the two together. A row with the organization of another project is impossible.
- Each read of a project takes a value that only the guard makes, and that has the organization. So the code of a query with no organization does not compile.
- One test goes over each row of the table of the routes, each action and each MCP tool, with two organizations. A new one with no case in the test fails.

## The URLs with no organization

| URL | Why it has none |
| --- | --- |
| `/` | It finds the organization of the person. |
| `/callback` | A provider knows one URL of the app. The sealed cookie of the sign-in has the provider and the page to go back to. |
| `/health` | It is of the server. |
| `/app/…`, `/aula-npm/…`, `/aula-cdn/…` | The files of aula are the same for each organization, and anyone can read them. |
| `/.well-known/…` | The standards put it before the path of the organization ([ADR 28](28-cloud-own-oauth-for-mcp.md)). |

- An organization cannot have an address that is the first part of one of these paths. The table of the routes gives the list, and the server does not start with such an address.
- A new path with no organization starts with `/-/`. An address starts with a letter or a digit, so the two never meet.
- The address of an organization never changes, because the public links have it.

## The accounts

- An issuer and its subject together are an identity, and each identity has its own account. Nothing joins two accounts, also when they have the same email. So a person who uses two organizations with different issuers has two accounts.
- The tables let one account have more identities.
- `forcedAdminEmail` compares only the email. This is safe because an organization has one provider, so only that provider gives the emails of its members. When one account can have identities of two providers, the check must also ask which of them gave the email.
