# ADR 65: a person has one of two levels

## Decision

Each person of an aula-cloud install has one level:

| Level | What the person can do |
| --- | --- |
| `write` | All, but not the actions of an admin. A new person has this level. |
| `admin` | All. Only an admin archives a project, [reads an archived one](25-cloud-visibility.md#who-reads-an-archived-project), makes a project [public](25-cloud-visibility.md#a-public-project) and changes the level of a person. |

The environment variable `FORCED_ADMIN_EMAIL` names one person who is always an admin. The server does not start without it. No admin can change this person's level.

An admin changes a level on the page **People**. Each person can open the page.

## How the server checks

- The level is read with each request. A change works at the next request, also in a browser that is signed in.
- An action that needs a right takes the value `Allowed` in place of a person. Only the check of the level makes this value, so an action with no check does not compile. [`levels.rs`](../../crates/aula-cloud-server/src/levels.rs) has the rights.
- A refused request gets `403`, with a text that says who can do the action.
- The web app shows a control that the person cannot use. It is disabled, and a line says why. **Show archived projects** is only in the menu of an admin.

## Who a person is

The table `people` has one row for each subject of the issuer, with an id that never changes. The other tables have this id. The email is only in `people`, and each new ID token of the person writes it again. So a person keeps their level when their email changes.

The forced admin is found by email, because a person who installs the server knows the email and not the subject.

## Why

- An archive hides the work of all the team, so fewer people can do it.
- With no forced admin, a new install has no admin, and the last admin could remove their own level.
- The issuer does not give the level: each company names its groups in another way, and a change there needs its administrator.

## Consequences

- There are no levels for one project: a level is for the whole install.
- The MCP tools need no level to write: no tool archives a project, makes it public or changes a level. The level decides only if the agent reads the archived projects.
