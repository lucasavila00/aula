# ADR 41: Code mode shows the infrastructure; the regular mode shows videos

An agent writes the code of the videos. A person watches the videos, reviews them and publishes them.

## Decision

The aula-cloud web app is for the person, and it has two modes. The **regular mode** shows the videos. **Code mode** also shows what is below them: git, the commits, the raw code and the builds. It is for whoever wants to know why something happens, at the deepest level.

For example, a draft changes every video, and a person asks why. Code mode shows the answer in the code diff: a file in `shared/` that all the videos use changed, or the theme of the playlist changed. Git is how the app stores the videos, so the answer is always there.

One rule decides what a page shows:

> The regular mode shows names, videos, words, people and times. It shows no commit, no internal id and no build detail.

Code mode is off by default, and it usually stays off. A person turns it on in the profile menu, and the app keeps the setting for that person.

## What each mode shows

| Part | Regular mode | Code mode adds |
| --- | --- | --- |
| Tabs of the home page | Projects, Activity | Builds |
| Tabs of a project | Videos, Drafts, History, Settings | Code, Builds (before Settings) |
| Tabs of a draft or a version | Changes, Videos, Comments (a draft) | Commits, Builds |
| Project, draft, video, chapter | The name, the title or the heading | The address of the project, the branch, the video id, the chapter id |
| Version | The number, the title, who published it, when, and the name of its draft | The commit hashes |
| Changes of a draft or a version | The videos and chapters that changed, with their words | The code diff and the base commit |
| Comments | The text, who wrote it and the day. **Ask agent** copies a text for the agent, with the id in it | The start of the id, for example `#3f2a91c4`, and the commit that an agent closed a comment on a draft with |
| Commits | Nothing: no list, no count, no hash, and no link to a commit page | The commits of a draft or a version, and the page of each commit |
| State of a build | Whether it runs, passed or failed | The build number, the commit that it built and its place in the queue |
| Way up of a build | Its draft, or History for a version | The tab Builds of the project, in place of the draft |
| Page of a build | The state, the errors and the warnings, the videos, **Ask agent**, and **Retry**, or **Stop** and **Restart** while the build is not ended | The commit, the branch, the attempts, and each step with its time and its log |

## Rules

- **Code mode only adds.** A page has the same layout, order and default tab in both modes.
- **An error is never hidden.** A person in the regular mode must be able to see that a build failed, and why.
- **A regular page never needs code mode.** A person can create, review, rename, publish and archive without it.
- **Code mode is not a permission.** It hides controls and text. A person who opens the URL of a code page sees that page ([ADR 25](25-cloud-visibility.md)).
- **A URL can contain an id of a video or a commit.** The rule is for what the page shows, not for its URL. The id of a project is in no URL and on no page: its address is.

## The agent

The agent always works in code mode. The MCP tools have no modes: they give the agent the branches, the commits, the build ids and the errors, because it writes the code and pushes it with git.

No MCP tool publishes. The agent gives the person the link of the draft page, and the person publishes there.

The video card of the MCP tools is for the person in the chat. It always follows the regular mode, and it has no switch.

## Where the rule does not apply

| Place | What it shows |
| --- | --- |
| The dialog that creates a project, and the tab **Settings** of a project | The address of the project, because the person can change it there. |
| **About** in the profile menu | The version and the commit of the install. They identify the app, not a project. |
| **Info** in the "…" menu of a draft, a version, a commit or a build | The version of aula that made the videos, the version of the app, and the ids of the voices. It is the same in both modes. No page and no video card shows them. |

## Why

Most people open the app to watch a video and decide if it is ready. A hash or a branch id does not help them decide, and it takes the place of the name that does. When a person does want to look below the videos, the app has it one switch away.

One rule for all pages also decides each new page: if a value is an id, a commit or a build detail, it goes in code mode.
