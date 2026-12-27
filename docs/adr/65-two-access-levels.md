# ADR 65: A person has one of two levels

| Level | What the person can do in an install |
| --- | --- |
| `write` | All but the actions of an admin. A new person has this level. |
| `admin` | All. Only an admin archives a project, [reads an archived one](25-cloud-visibility.md#who-reads-an-archived-project), makes a project [public](25-cloud-visibility.md#a-public-project) and changes a level. |

- A level is for the whole install.
- `FORCED_ADMIN_EMAIL` names one person who is always an admin, and nobody can change that. The server does not start without it.
- The issuer does not give the level: each company names its groups in another way.

## The check

- The level is read with each request, so a change works at the next one.
- An action that needs a right takes the proof of the check as a value.

## Who a person is

A person is the subject of the issuer, with an id that never changes. Only the table `people` has the email, and each sign-in writes it again. So a person keeps their level when their email changes.
