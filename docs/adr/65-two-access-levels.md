# ADR 65: A person has one of two levels in an organization, and the installation has its admins

| Level | What the person can do in an organization |
| --- | --- |
| `write` | All but the actions of an admin. A new person has this level. |
| `admin` | All. Only an admin archives a project, [reads an archived one](25-cloud-visibility.md#who-reads-an-archived-project), [changes the visibility of a project](25-cloud-visibility.md#visibility), sees the people of the organization, and changes a level. |

- A level is for one [organization](77-organizations-own-the-projects.md): an admin of an organization is not an admin of another one.
- A person who makes an organization is its admin. Nobody can take the level of its last admin.
- `seedOrg.orgAdminEmail` of the config names one person who is always an admin of that organization, and nobody can change that.
- The issuer does not give the level: each company names its groups in another way.

## An admin of the installation

An admin of the installation changes [its settings](../cloud/install.md#the-settings) and adds and removes its admins. The settings are for all the organizations, and a person who makes an organization is its admin. So an admin of an organization cannot have this right.

- **It is not a third level.** It gives nothing in an organization: a person who is not a member sees none of its private projects.
- **`seedOrg.installationAdminEmail` of the config names the first one.** Nobody can take the right of this person. So an installation always has an admin.
- **An admin adds another one by email**, after that person signed in one time.
- **The pages are at `<app>/-/settings`**, outside the organizations: the settings, the admins and the activity. The installation has its own activity, and no organization sees it.

## The check

- The level is read with each request, so a change works at the next one.
- A page that only an admin of an organization has, and its tab, have the tag **Organization admin**. The pages of the installation have the tag **Installation admin**.
- An action that needs a right takes the proof of the check as a value. The proof of an admin of the installation has another type than that of a right in an organization, so the code cannot use one for the other.

## A narration URL

A narration URL is a secret URL, for the voices of aula-cloud on the computer of a person. It answers [the two requests of a speech server](../contracts/speech-server.md#aula-cloud-is-a-speech-server), and nothing else: it opens no project and no video.

- **Each member makes one**, with the MCP tool `make_narration_url`. The use counts for this person, and [the limits](34-cloud-rate-limits.md#the-limits-of-one-person) protect the money. So it needs no right of an admin.
- **It opens each voice**, those of aula too.
- **It works for one hour.** For more time, the agent makes a new one. Nobody stops one before that.
- **Each request checks the person**: the URL works only while they are signed in and a member of the organization.
- **The server keeps nothing about it.** The URL has a signed token, as the link of a download has.

## Who a person is

A person is an account, with an id that never changes. The issuer and its subject together find the account. Only the table `people` has the email, and each sign-in writes it again. So a person keeps their level when their email changes.
