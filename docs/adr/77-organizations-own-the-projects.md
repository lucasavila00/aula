# ADR 77: Organizations own the projects

An install of aula-cloud has organizations. An organization has its projects and its members. Each URL of a project starts with the address of its organization: `<app>/acme/projects/finance`.

## The rules

1. **An install has one OIDC issuer.** It says who a person is. aula-cloud says what the person can do.
2. **All organizations are the same.** An [install admin](65-the-roles-in-an-organization.md#an-install-admin) changes what is for all of them, and is a person as all others in each organization.
3. **A private project is for the members of its organization.** The two public visibilities are for anyone ([ADR 25](25-cloud-visibility.md)).
4. **Each request asks two questions.** Is the sign-in good? Is the person a member of this organization? A person who is not a member gets what a person with no sign-in gets: the public links, the listed projects and the home page that shows them. For all the rest, the answer is the one of a thing that does not exist.

Each project is in one organization, and never changes it. A person can be in many organizations, with one account and one sign-in.

One function says in which organizations a person is, and with which [role](65-the-roles-in-an-organization.md): `Server::memberships` (`crates/aula-cloud-bff/src/orgs.rs`). Only four functions add a member: `create_org` and `join_at_sign_in` of the same file, `add_member` (`crates/aula-cloud-bff/src/people.rs`), with which an organization admin adds a person, and `set_owner` (`crates/aula-cloud-bff/src/install_admin_panel.rs`), with which an install admin makes a person the owner. Only `end_membership` takes one out.

## How people get an organization

A new install has no organization, and the config names none. Two settings of the Install Admin Panel say how people get one. The two are off in a new install. [The install page](../cloud/install.md#the-organizations) says how to use them.

| Setting | What it does |
| --- | --- |
| **People can make organizations** | A person makes an organization, and is its owner. When it is off, nobody can: an install admin has no exception. |
| **Organizations can add everyone who signs in** | An organization can [add each person at the sign-in](65-the-roles-in-an-organization.md#everyone-who-signs-in-joins), with a role that it chooses. |

An organization admin can also [add a person](65-the-roles-in-an-organization.md#who-joins-and-who-goes). This needs no setting.

The install of a team has one organization, which adds everyone. Then it turns off the first setting. An open install has only the first one.

## Nothing has two owners

- In an organization, an address is of one project, and a `linkId` is of one project. A primary key with the organization guarantees it, not a check before the write. Two organizations can have the same address or `linkId`: their links are different.
- An address of an organization is of one organization forever, also after a rename. It is a primary key too.
- A table that has a project and an organization has one foreign key on the two together. A row with the organization of another project is impossible.
- Each read of a project takes a value that only the guard makes, and that has the organization. So the code of a query with no organization does not compile.
- One test goes over each row of the table of the routes, each action and each MCP tool, with two people who each have an organization. A new one with no case in the test fails.

## A rename

The owner changes the name and the address of the organization. Each old address continues to work, in pages, public links, embeds, MCP and git. The activity of the organization shows the change.

## The URLs with no organization

The sign-in, the OAuth server of the MCP clients and the MCP server are of the install. The files of aula and `/health` are too. An organization cannot have an address that is the first part of one of these paths: [the table of the routes](../../crates/aula-cloud-contract/src/routes.rs) gives the list.

A new path with no organization starts with `/-/`. An address starts with a letter or a digit, so the two never meet.
