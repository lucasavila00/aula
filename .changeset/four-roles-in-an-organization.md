---
"@beff/aula-cli": minor
---

aula-cloud: each member of an organization has one of four roles, in place of the levels `write` and `admin`.

| Role | What it can do |
| --- | --- |
| **Reader** | Watch all the videos and all the drafts, and write issues, comments and answers |
| **Writer** | Also make projects, push, publish, and make MP4 files and narration URLs |
| **Admin** | Also archive a project, change who watches it, change a role, and choose who joins |
| **Owner** | Also rename the organization, and transfer it to another member |

An organization has a new page **Settings**. There, the owner changes the name and the address, and transfers the organization. **Rename** is not in the menu of the home page now. With **Everyone who signs in joins**, the owner and the admins choose if each person who signs in joins the organization, and with which role.

An archived project refuses four things only: a push, a new issue, a new comment or answer, and a change of its settings. An organization admin does all the rest as before: for example, publish a draft, stop and retry a run, and clone.

The config names no organization. A new install has none: an install admin turns on **People can make organizations** in the Install Admin Panel, and makes the first one in the web app.

This release changes the tables of the database: stop all the old servers first, then start the new ones.

After the update:

- **Nobody joins an organization at the sign-in.** If `autoJoinOrg` had an organization, turn on **Organizations can add everyone who signs in** in the Install Admin Panel. Then set **Everyone who signs in joins** on the page **Settings** of the organization. The members of now stay members.
- **Each organization has one owner.** It is the person who made it. If nobody knows who made it, it is the admin with the oldest account. If it has no admin, it is the member with the oldest account. For the organization of `seedOrg`, this can be another person than the one of `seedOrg.adminEmail`: that right was only in the config. Look at the page **People** of the organization. The owner can transfer it on the page **Settings**.
- A member with the level `write` is a writer, and one with the level `admin` is an admin.
