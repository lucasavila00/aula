# ADR 41: Code mode shows the infrastructure; the regular mode shows videos

## Decision

The aula-cloud web app has two modes. The **regular mode** is for a person who watches, reviews and publishes videos. **Code mode** is for whoever wants to see the infrastructure below the videos: git, the commits, the raw code, and why something happens at the deepest level. It adds these to the same pages.

One rule decides what a page shows:

> The regular mode shows names, videos, words, people and times. It shows no commit, no internal id and no pipeline detail.

Code mode is off by default, and it usually stays off. A person turns it on in the profile menu, and the app keeps the setting for that person.

## What each mode shows

| Part | Regular mode | Code mode adds |
| --- | --- | --- |
| Tabs of the home page | Projects | Builds, Deployments |
| Tabs of a project | Videos, Drafts, History | Code, Builds, Deployments |
| Project, draft, video, chapter | The name, the title or the heading | The id: the repository, the branch, the video id, the chapter id |
| Version | The number, the title, who published it, when, and the name of its draft | The commit hashes and the aula version |
| Changes of a draft or a version | The videos and chapters that changed, with their words | The code diff and the base commit |
| Commits | Nothing: no list, no count, no hash, and no link to a commit page | The commits of a draft or a version, and the page of each commit |
| State of a build | Whether it runs, passed or failed | The build number and the commit that it built |
| Page of a build | The state, the failed step, the error text and **Retry** | The pipeline id, the full commit hash, the branch, each step with its time, and **Run from** a step |

## Rules

- **Code mode only adds.** A page has the same layout, order and default tab in both modes.
- **An error is never hidden.** A person in the regular mode must be able to see that a build failed, and why.
- **A regular page never needs code mode.** A person can create, review, rename, publish and archive without it.
- **Code mode is not a permission.** It hides controls and text. A person who opens the URL of a code page sees that page ([ADR 25](25-cloud-visibility.md)).
- **A URL can contain an id.** The rule is for what the page shows, not for its address.

## Where the rule does not apply

| Place | What it shows |
| --- | --- |
| The form that creates a project | The id, because the person chooses it there. |
| **About** in the profile menu | The version and the commit of the install. They identify the app, not a project. |
| The text that the MCP tools give to an agent | Branches, commits and pipeline ids. The agent needs them for git. |
| The video card of the MCP tools | Always the regular mode. A person reads the card, and it has no switch. |

## Why

Most people open the app to watch a video and decide if it is ready. A hash or a branch id does not help them decide, and it takes the place of the name that does. Sometimes a person wants to look below the videos, at the git history, the code or the steps of a build. The app keeps all of that one switch away.

One rule for all pages also decides each new page: if a value is an id, a commit or a pipeline detail, it goes in code mode.
