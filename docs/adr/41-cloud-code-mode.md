# ADR 41: The regular mode shows videos, and code mode shows what is below them

An agent writes the code of the videos. A person watches the videos, reviews them and publishes them. So the web app has two modes.

> **The regular mode shows names, videos, words, people and times. It shows no commit, no internal id, no build and no run.**

**Code mode** also shows git, the commits, the code, the builds, the runs, the queue and the warnings.

A person turns code mode on in the page **Settings** of their profile menu. It is off at first. Each page of code mode has the tag **Code mode** beside its title, and its tab has the icon of the tag, so a person knows that the others can work without it.

## The rules

- **Code mode only adds details.** A page has the same layout, order and first tab in both modes.
- **An error is never hidden.** In the regular mode, a draft, a version or an MP4 file that is not ready says so in words for a person, with the one thing that the person can do: **Retry**, or **Ask agent**. Code mode adds the errors.
- **The regular mode shows the revisions of a draft.** A revision is one push to the draft. A person sees its number, the first line of its message, its person, its time and whether its videos are ready. Each page that shows a video of a draft says which revision it is, and whether it is the newest. Code mode adds the commit and the run.
- **A revision is of a draft, and a version is published.** The two words do not change places.
- **A regular page never needs code mode.**
- **Code mode is not a permission.** The pages of a run, of the runs, of a commit and of the code are pages of code mode. A person who opens the URL of one sees all of it, also with code mode off.
- **With code mode off, the server sends no run, no error and no detail of a build to a regular page.** Two ids are the exceptions, because a button sends them back: the commit of a draft (**Publish** and the comments), and the number of a run (**Retry**). The page does not show them.
- **A URL can have the id of a commit, the `linkId` of a video, or the `localId` of a video together with its revision or version** ([ADR 82](82-only-the-link-id-is-a-stable-reference.md)). The id of a project is in no URL and on no page: its address is.

These places show a detail in both modes, because the person needs it there: the address of a project where a person sets it, **About** (the version of the install), and **Info** of a draft, a version, a commit or a build (the versions and the voices). The text that **Ask agent** gives is for the agent, so it can have the words of git.

## The agent

- **No MCP tool publishes.**
- The video card in a chat is for the person, so it follows the regular mode.
