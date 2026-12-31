# ADR 65: A person has one of four roles in an organization, and the install has install admins

| Role | What the person can do in an organization |
| --- | --- |
| **Reader** | Watch all the videos and all the drafts, read each page of a project, connect an agent, and write issues, comments and answers. |
| **Writer** | Also make projects, push, publish, make MP4 files, make [narration URLs](#a-narration-url), and change what other people wrote: close an issue, a comment or a draft, and change a name. |
| **Admin** | Also archive a project, [read an archived one](25-cloud-visibility.md#who-reads-an-archived-project), [change the visibility of a project](25-cloud-visibility.md#visibility), see the people, change a role, invite and remove people, and choose who joins. |
| **Owner** | Also rename the organization, and transfer it to another member. |

- **A role is for one whole [organization](77-organizations-own-the-projects.md).** A project has no roles. An admin of one organization is not an admin of another one.
- **An agent has the role of its person.** A git token and a narration URL have it too.
- **An organization has one owner:** the person who made it. An index of the database guarantees it.
- **Only the owner and an install admin change the owner.** The owner transfers the organization to a member. [An install admin](#an-install-admin) chooses a person of the install in the Install Admin Panel: a person who is not a member joins. In both cases, the old owner becomes an admin.
- An organization admin gives the roles Reader, Writer and Admin.
- The issuer does not give the role: each company names its groups in another way.

## Who joins and who goes

- **An organization admin invites an email**, with the role Reader, Writer or Admin. When a person with this email is in aula-cloud, they are a member at once. If not, they become a member when an account gets this email: at a sign-in, or when the issuer gives a new email between two sign-ins. aula-cloud sends no email.
- **The field suggests the emails that the install knows:** each person who signed in, and each person whom an organization invited. So an organization admin sees the emails of other organizations too.
- An invitation is one row for an email in an organization. A second one gives another role. The row goes away when the person joins, or when an organization admin cancels it.
- **An organization admin removes a member, and each member can leave.** The owner does neither: they transfer the organization first.
- **What the person made stays:** their commits, versions, issues, comments and activity.
- **Only an invitation brings them back.** An organization that adds each person who signs in does not add them again.
- The activity of the organization has each invitation, each cancelled one, and each person who left or was removed.

## Everyone who signs in joins

An organization can add each person who signs in. Its setting **Everyone who signs in joins** has the role that they get: Reader, Writer or Admin. Its first value is **Off**. The owner and the admins change it.

- A person joins at their next sign-in. A member keeps their role, and an invitation gives its own role.
- The switch **Organizations can add everyone who signs in** of the Install Admin Panel lets organizations do this. When it is off, the setting is hidden and does nothing. It keeps its value.

## An install admin

An install admin opens the Install Admin Panel, at `<app>/-/install-admin-panel`. There they change [the settings](../cloud/install.md#the-settings), see the list of the organizations, the list of the people and the activity of the install, and change the owner of an organization. The settings are for all the organizations, and a person who makes an organization is its owner. So an organization admin cannot have this right.

- **The right opens the panel and its actions, and nothing else.** On each other page, action and tool, an install admin is a person as all others.
- **Only `installAdmins` of the config names the install admins.** It has one email or more, so an install always has one. No page and no table can add one. A person has the right while the config names their email.
- **Only two places read this list:** the check of the panel, and the link **Install Admin Panel** in the menu of the profile. The two call one function (`crates/aula-cloud-bff/src/install_admin_panel.rs`), and the value of a person in the code does not have the right.
- **The panel is outside the organizations.** It shows how many members and projects an organization has, but no name of a project. The install has its own activity, and no organization sees it.

## The check

- The role is read with each request, so a change works at the next one. This is also so for a git token and for a narration URL.
- **Each action, each MCP tool and each push names the right that it needs.** One function, `Right::role` (`crates/aula-cloud-rules/src/roles.rs`), says which role has each right. No other code compares roles to know what a person can do. Some code looks if a role is that of the owner, only to protect the one owner.
- The web app shows no button that the role cannot use. The answer of a refused tool says which role is necessary, and who can give it.
- A page that only an organization admin has shows the tag **Organization admin** beside its title. Its tab has the icon of the tag. The Install Admin Panel has its own title and tabs, and no tag.
- Each row of the table of the routes names who can ask, and a row with no such name does not compile. The check runs before the code of the action, and gives it a proof as a value. Some functions below that code take no proof: they trust their caller. One test asks for each route, and another one for each tool, with each role. A new route or a new tool with no role in these tests makes them fail. The proof of an install admin has another type than that of a right in an organization, so the code cannot use one for the other. Only the functions of the panel take it.

## A narration URL

A narration URL is a secret URL, for the voices of aula-cloud on the computer of a person. It answers [the two requests of a speech server](../contracts/speech-server.md#aula-cloud-is-a-speech-server), and nothing else: it opens no project and no video.

- **Each writer makes one**, with the MCP tool `make_narration_url`. The use counts for this person, and [the limits](34-cloud-rate-limits.md#the-limits-of-one-person) protect the money. So it needs no organization admin.
- **It opens each voice**, those of aula too.
- **It works for one hour.** For more time, the agent makes a new one. Nobody stops one before that.
- **Each request checks the person**: the URL works only while they are signed in and a writer of the organization.
- **The server keeps nothing about it.** The URL has a signed token, as the link of a download has.

## Who a person is

A person is an account, with an id that never changes. The issuer and its subject together find the account. The table `people` has the email, and each sign-in writes it again. Only the invitations and the activity have an email too. So a person keeps their role when their email changes.
