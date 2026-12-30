# ADR 65: A person has one of two levels in an organization, and the install has install admins

| Level | What the person can do in an organization |
| --- | --- |
| `write` | All but the actions of an organization admin. A new person has this level. |
| `admin` | All. Only an organization admin archives a project, [reads an archived one](25-cloud-visibility.md#who-reads-an-archived-project), [changes the visibility of a project](25-cloud-visibility.md#visibility), sees the people of the organization, and changes a level. |

- A level is for one [organization](77-organizations-own-the-projects.md): an admin of one organization is not an admin of another one.
- A person who makes an organization is its admin. Nobody can take the level of its last admin.
- `seedOrg.orgAdminEmail` of the config names one person who is always an admin of that organization, and nobody can change that.
- The issuer does not give the level: each company names its groups in another way.

## An install admin

An install admin opens the Install Admin Panel, at `<app>/-/install-admin-panel`. There they change [the settings](../cloud/install.md#the-settings), and see the list of the organizations, the list of the people and the activity of the install. The settings are for all the organizations, and a person who makes an organization is its admin. So an organization admin cannot have this right.

- **The right opens the panel and its actions, and nothing else.** On each other page, action and tool, an install admin is a person as all others.
- **Only `installAdmins` of the config names the install admins.** It has one email or more, so an install always has one. No page and no table can add one. A person has the right while the config names their email.
- **Only two places read this list:** the check of the panel, and the link **Install Admin Panel** in the menu of the profile. The two call one function (`crates/aula-cloud-bff/src/install_admin_panel.rs`), and the value of a person in the code does not have the right.
- **The panel is outside the organizations.** It shows how many members and projects an organization has, but no name of a project. The install has its own activity, and no organization sees it.

## The check

- The level is read with each request, so a change works at the next one.
- A page that only an organization admin has, and its tab, have the tag **Organization admin**. The Install Admin Panel has its own title and tabs, and no tag.
- An action that needs a right takes the proof of the check as a value. The proof of an install admin has another type than that of a right in an organization, so the code cannot use one for the other. Only the functions of the panel take it.

## A narration URL

A narration URL is a secret URL, for the voices of aula-cloud on the computer of a person. It answers [the two requests of a speech server](../contracts/speech-server.md#aula-cloud-is-a-speech-server), and nothing else: it opens no project and no video.

- **Each member makes one**, with the MCP tool `make_narration_url`. The use counts for this person, and [the limits](34-cloud-rate-limits.md#the-limits-of-one-person) protect the money. So it needs no right of an organization admin.
- **It opens each voice**, those of aula too.
- **It works for one hour.** For more time, the agent makes a new one. Nobody stops one before that.
- **Each request checks the person**: the URL works only while they are signed in and a member of the organization.
- **The server keeps nothing about it.** The URL has a signed token, as the link of a download has.

## Who a person is

A person is an account, with an id that never changes. The issuer and its subject together find the account. Only the table `people` has the email, and each sign-in writes it again. So a person keeps their level when their email changes.
