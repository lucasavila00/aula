# ADR 77: Organizations own the projects

An install of aula-cloud has organizations. An organization has its projects and its members. Each URL of a project starts with the address of its organization: `<app>/acme/projects/finance`.

## The rules

1. **An install has one OIDC issuer.** It says who a person is. aula-cloud says what the person can do.
2. **All organizations are the same.** No level is above them. The person who writes the settings file runs the install.
3. **A private project is for the members of its organization.** The two public levels are for anyone ([ADR 25](25-cloud-visibility.md)).
4. **Each request asks two questions.** Is the sign-in good? Is the person a member of this organization? A person who is not a member gets what a person with no sign-in gets: the public links, the listed projects and the home page that shows them. For all the rest, the answer is the one of a thing that does not exist.

Each project is in one organization, and never changes it. A person can be in many organizations, with one account and one sign-in.

One function says in which organizations a person is, and at which level: `Server::memberships` (`crates/aula-cloud-bff/src/orgs.rs`). Only `join`, in the same file, adds a member.

## The three settings

Each of them works with no other one. [The install page](../cloud/install.md#the-organizations) has their values.

| Setting | What it does |
| --- | --- |
| `seedOrg` | The server makes this organization at its start, and gives it its name. One person is always an admin of it. |
| `autoJoinOrg` | Each person joins this organization at the sign-in. |
| `canCreateOrgs` | People can make organizations. |

The install of a team has the first two, and nobody makes another organization. An open install has only the third one, and starts empty.

## Nothing has two owners

- In an organization, an address is of one project, and a `linkId` is of one project. A primary key with the organization guarantees it, not a check before the write. Two organizations can have the same address or `linkId`: their links are different.
- An address of an organization is of one organization forever, also after a rename. It is a primary key too.
- A table that has a project and an organization has one foreign key on the two together. A row with the organization of another project is impossible.
- Each read of a project takes a value that only the guard makes, and that has the organization. So the code of a query with no organization does not compile.
- One test goes over each row of the table of the routes, each action and each MCP tool, with two people who each have an organization. A new one with no case in the test fails.

## A rename

An admin changes the name and the address of the organization. Each old address continues to work, in pages, public links, embeds, MCP and git. `autoJoinOrg` finds a renamed organization by its old address.

Nobody can rename the organization of `seedOrg`. Its name and its address come only from the settings, and the server writes the name at each start.

## The URLs with no organization

The sign-in, the OAuth server of the MCP clients and the MCP server are of the install. The files of aula and `/health` are too. An organization cannot have an address that is the first part of one of these paths: [the table of the routes](../../crates/aula-cloud-contract/src/routes.rs) gives the list.

A new path with no organization starts with `/-/`. An address starts with a letter or a digit, so the two never meet.
