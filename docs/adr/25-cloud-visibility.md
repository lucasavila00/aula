# ADR 25: Who can see a project of aula-cloud

A member of an [organization](77-organizations-own-the-projects.md) has access to all its projects, and to nothing of another organization. A new project is private: each of its links needs a sign-in. An organization admin can change [its visibility](#visibility).

[The table of the routes](../../crates/aula-cloud-contract/src/routes.rs) says who can ask for each path. A path is closed to a person with no sign-in, unless the scope of its row opens it. [The contract of the URLs](../contracts/public-urls.md#who-can-open-what) has the answers.

## One origin

An install has one host name, `<app>`, for the web app, git, MCP, the video links and the files of the videos. So a file of a build must never run in a browser:

- A build gives only clips, pictures, and the files that only the player reads. A build with another file fails. The server writes the page of a video, with [the player of the version](../contracts/build-play.md#the-player-of-a-version).
- A file of a build has headers that stop each script in it.
- The code of a video never runs in a page ([ADR 64](64-a-player-is-dynamic-or-prebuilt.md)).

The files of a site need an access check, also when the caller knows the id of the site. The frame of a video uses the cookie of the sign-in. A card in a chat has no cookie, so its path has a key for one site. Both keys end with [their sign-in](28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys).

## With no sign-in

A person with no sign-in gets only the home page, what an unlisted or a public project opens, and the MP4 file of [a link that an agent gave](../contracts/public-urls.md#the-link-of-an-mp4-file).

- The home page of an organization shows its listed projects. When there are none, it tells nothing of the other ones.
- A request with no sign-in writes nothing of a project, and starts no build.
- The link of an MP4 file works for 15 minutes, because a chat can show it to other people. It is a path of `<app>`: the bucket can be in a private network.
- A closed page gives the same sign-in when nothing is there. So it does not tell that a video or a project exists.

## Visibility

| Visibility | Who can watch |
| --- | --- |
| **Private** | Only the members of the organization |
| **Unlisted** | Anyone with the link of a published video. Nothing lists the videos. |
| **Public** | Anyone. The home page and the pages of the project list the published videos. |

The data has `private`, `public-unlisted` and `public-listed`. A *listed project* in these docs is a project with the visibility **Public**.

Each member sees the visibility beside the name of the project. Other people do not.

- Only an [admin](65-the-roles-in-an-organization.md) changes it, in the web app. No MCP tool does.
- A published video has the same link for each visibility and each person: `<app>/<org>/v/<link id>` ([ADR 66](66-the-link-of-a-video-is-in-aula-json.md)).
- In an organization, a link id opens one video of the published version, and nothing else. In an unlisted project, its page names no project and no other video.
- A search engine can find only the pages of a listed project, and the home page when it lists one.
- A change works at the next request.

## Archive

Only an organization admin archives a project, in the web app. No MCP tool does it. An archive hides the project from each person who is not an organization admin, and closes it for all. It deletes nothing: [the operator can open the project again](../cloud/install.md#restore-an-archived-project).

- Each write is refused, and a clone too, because it is the start of a push. Only **Stop** and **Move to top** of [a build](39-cloud-build-states.md) stay.

### Who reads an archived project

- Each organization admin, in the web app and in a chat. On the page **Projects**, an organization admin chooses **Archived**.
- Nobody else. They get the answer of a project that does not exist, and git gives [one answer](../contracts/git.md#a-push) to each address with no valid token.
