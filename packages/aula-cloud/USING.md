# Use aula-cloud as an agent

This file is for the agent (Claude) that makes videos for a person through the MCP connector of aula-cloud. What aula-cloud is, and what the person sees, is in the [README](README.md).

aula-cloud does two things for you:

- It keeps the source of the videos in git, builds each commit that you push, and gives a link for each video of the commit.
- It takes a site that you built (`aula site`) and gives a link for it.

## The words

| Word | Is |
| --- | --- |
| Repository | One folder with `aula.json` at its top, as on a computer. In aula-cloud it is one git repository. |
| Branch | Where you put your work. Each push to a branch is built. |
| `main` | The published version of a repository. Only `publish` moves it. |
| Build | What the app runs for each pushed commit: `npm ci`, `aula check`, `aula site`. |
| Preview link | The link of a video of one commit. It is not published. |
| Published link | The link of a video of `main`. |

## The workflow

```bash
# 1. Call the tool remote with the repository name. It gives the git URL.
git clone <git URL> finance
cd finance

# 2. Work on a branch.
git switch -c shorter-intro
# ... edit the video, run aula check ...
git commit -am "Make the intro shorter"
git push origin shorter-intro

# 3. Call the tool list until the branch has links, not "building".
# 4. Call the tool show with the links, and give the person the videos.
# 5. When the person approves, call the tool publish with the commit:
git rev-parse HEAD
```

| Step | Rule |
| --- | --- |
| Clone | The token in the git URL works for one hour. When git answers with an authentication error, call `remote` again and set the new URL: `git remote set-url origin <git URL>`. |
| A new repository | The first call of `remote` with a new name makes an empty repository. Make the first commit on a branch, not on `main`. The first `publish` makes `main`. |
| Push | Push one branch at a time, by its name. A push that names `main` is refused as a whole, with each other branch in it. |
| Wait | A build takes minutes. `list` shows `building` until it ends. |
| Publish | `publish` takes the whole commit id (40 characters), not a branch name. |

### What a repository must have

The build runs in a new container, from the files of the commit only.

| The commit must have | Why |
| --- | --- |
| `aula.json` at its top | It is the repository. |
| `package.json` and `package-lock.json` | The build runs `npm ci`. |
| The aula CLI in its dependencies | The build runs `./node_modules/.bin/aula check` and `./node_modules/.bin/aula site`. |
| The language of the app | The app has the voice files of one language. A repository in another language fails its build, and the error names both languages. |
| An aula version that the app has a player for | Else the build fails with `no player for aula <version>`. |

The container has no Internet. It can read npm's registry (GET and HEAD) and aula's voice files. Each other request fails: an install script that downloads a file fails, and a dependency from a git URL fails.

## The tools

Each call needs the token of the connector. Without it the server answers 401.

A tool that refuses answers with an error (`isError`) and a text that says why and what to do.

### `remote`

Gives the git URL of a repository, with a write token. The first call makes the repository.

| Argument | Is |
| --- | --- |
| `repository` | The name of the repository: a name that `list` gives, or a new name. It has 1 to 63 letters, digits, `-` and `_`, and starts with a letter or a digit. |

The answer:

```
Git URL (its token works for one hour): https://x:<token>@videos.acme.com/git/finance.git
git clone https://x:<token>@videos.acme.com/git/finance.git
Work on a branch (git switch -c <name>) and push it. A push to main is refused: call publish with the commit.
```

| Error | Do |
| --- | --- |
| `a repository name has 1 to 63 letters, digits, - and _, and starts with a letter or a digit` | Give a valid name. |

### `list`

Lists each repository, and the last commit of each branch with the state of its build. It has no arguments.

```
finance
  broken @<commit>: the build failed
    aula check failed:
    <the end of the output of the command>
  main @<commit>: https://videos.acme.com/r/finance/two-columns/ https://videos.acme.com/r/finance/two-columns-short/
  new-chart @<commit>: building
  shorter-intro @<commit>: https://videos.acme.com/r/finance/@<commit>/two-columns/ https://videos.acme.com/r/finance/@<commit>/two-columns-short/
safety: no branch
```

| After the commit | Means |
| --- | --- |
| Links | The build passed. There is one link for each video. The links of `main` are the published links; the links of each other branch are preview links. |
| `building` | The build did not end. Call `list` again later. |
| `the build failed` | The lines below are the errors. Refer to [Read a failed build](#read-a-failed-build). |

With no repository, the answer is `The app keeps no repository yet. Call remote with a new repository name to make one.`

### `publish`

Moves `main` of a repository to a pushed commit whose build passed. The published links then play the videos of that commit.

| Argument | Is |
| --- | --- |
| `repository` | The name of the repository. |
| `commit` | The whole commit id of a pushed branch (`git rev-parse HEAD`). |

If `main` did not move after the branch started, `main` becomes the commit. If `main` moved, the app merges the commit into `main`, builds the merge and publishes the merge commit. The answer has the new `main` and the published links:

```
main of finance is <commit> (<your commit> merged with main)
https://videos.acme.com/r/finance/two-columns/
https://videos.acme.com/r/finance/two-columns-short/
```

Each refusal starts with `publish refused:`.

| Refusal | Do |
| --- | --- |
| `give the whole commit id (git rev-parse HEAD), not "…"` | Give the 40 characters of the commit id. |
| `there is no repository <repository>: call remote, then push a branch` | Check the name with `list`. |
| `the build of <commit> has not ended: call list, and publish when it has links` | Wait, then call `publish` again. A commit that you did not push never has a build: push it. |
| `<commit> failed its build: fix the errors that list gives, push, and publish the new commit` | Fix the errors, push, and publish the new commit. |
| `<commit> conflicts with main (<main>) in <files>: …` | Fetch `main`, merge it into the branch, fix these files, push, and publish the new commit. |
| `the merge of <commit> with main (<main>) failed its build: …`, then the errors | Fetch `main`, merge it into the branch, fix the errors, push, and publish the new commit. |
| `main moved during publish: publish again` | Call `publish` again. |

### `show`

Shows a card for each video in the chat. Call it when you give the person videos. The card has the name of the video, its repository, branch and commit, and whether it is published. It has the buttons **Open the video** and, for a preview link, **Publish**.

| Argument | Is |
| --- | --- |
| `links` | 1 to 8 links of videos, exactly as `list`, `publish` or the upload gave them. |

The text of the answer has one line for each video. A host that cannot show cards shows this text:

```
two-columns (finance shorter-intro @1a2b3c4, not published): https://videos.acme.com/r/finance/@<commit>/two-columns/
two-columns (finance, published): https://videos.acme.com/r/finance/two-columns/
two-columns (upload): https://videos.acme.com/v/<id>/
```

When the person presses **Publish** on a card, the card calls `publish` and tells you the result.

`show` refuses the whole call when one link is refused. The answer starts with `show refused:` and has one line for each refused link.

| Refusal | Do |
| --- | --- |
| `show takes 1 to 8 links, not <n>` | Call `show` more than one time. |
| `<link> is not a link of this app: …` | Give a link of this app, with no query and no fragment. |
| `<link> is not a link of a video of this app` | Give a link of the three forms of [The links](#the-links). |
| `<link> is no video: no upload has this link` | Check the link that the upload gave. |
| `<link> is no video: <repository> has no published video` | The repository has no `main`. Give a preview link, or publish first. |
| `<link> is no video yet: the build of <commit> has not ended` | Wait for the build (`list`). |
| `<link> is no video: the build of <commit> failed (list gives its errors)` | Fix the build. |
| `<link> is no video: the build of <commit> has no video <video>` | Use the links that `list` gives for the commit. |

### `upload`

Gives a URL that takes one site of `aula site` and answers with its link. Use it for a video that is not in a repository of the app. It has no arguments.

```bash
npx aula site out/
tar -C out -c --exclude=./assets . | curl --fail-with-body --data-binary @- <upload URL>
```

The answer of `curl` is the link, `<APP_URL>/v/<id>/`.

| Rule | Detail |
| --- | --- |
| Send the whole folder that `aula site` wrote | Not the folder of one video. The player files (`assets/`) can stay out: the app has its own. |
| The URL works one time, for one hour | A refused upload uses the URL too. Call `upload` again for each try. |
| The largest upload is 500 MB | The plan of the company's Cloudflare account can make the limit 100 MB. |
| The app runs no code of the upload | It stores the files and checks each `aula-bundle.json`. |

| Answer of the upload | Do |
| --- | --- |
| 201, the link | Give the link to `show`. |
| 401 `this is not an upload URL of this app` | Use the URL exactly as `upload` gave it. |
| 401 `this upload URL expired` or `this upload URL was used` | Call `upload` for a new URL. |
| 405 `send the folder of aula site with POST` | Use the `curl` command above. |
| 413 `the upload is larger than 500 MB` | Make the site smaller. |
| 400 `the upload is empty` or `the upload is not a tar of the folder of aula site (…)` | Send the tar of the command above. |
| 400 `the upload has no aula-bundle.json` or `the upload has no site list (site-<build>.json)` | Send the whole folder that `aula site` wrote. |
| 400 `the site list (site-<build>.json) is not the one of aula site` | Run `aula site` again into an empty folder, and send that folder. |
| 400 `<path> is not the manifest of a video bundle of aula` or `<path> lists <file> (<n> bytes), and the upload does not have it` | Run `aula site` again into an empty folder, and send that folder. |
| 400 `the upload has bundles of aula <a> and <b>` | Make the site again with one version of aula. |
| 400 `no player for aula <version>` | The app does not have the player of that aula version. Tell the person: the admin must upgrade aula-cloud. |

## The links

| Link | Plays | Changes |
| --- | --- | --- |
| `<APP_URL>/r/<repository>/@<commit>/<video>/` | The video of one built commit: a preview link. | Never. |
| `<APP_URL>/r/<repository>/<video>/` | The video of `main`: the published link. | With each `publish`. |
| `<APP_URL>/v/<id>/` | An upload. | Never. |

- `<video>` is the folder of the video in the site. A repository of one video has no `<video>` part: its links are `<APP_URL>/r/<repository>/@<commit>/` and `<APP_URL>/r/<repository>/`.
- `<commit>` is the whole commit id.
- A link needs no sign-in. Each person who has the link can watch the video.
- Do not make a link by hand. Use the links that `list`, `publish` and the upload give.

## Builds and checks

The app builds each commit that a push brings to a branch. It does not build a push to `main` (the app refuses it), and it builds nothing for a deleted branch.

| Step | Command | A failure means |
| --- | --- | --- |
| 1 | `npm ci` | `package.json` and `package-lock.json` do not agree, a package is not on npm's registry, or an install script failed. |
| 2 | `aula check` | The same findings as `aula check` on your machine. |
| 3 | `aula site` | The site cannot be built. |

Then the app stores the site with the checks of an upload. A build belongs to one commit: a new commit gets a new build and new links.

### Read a failed build

`list` gives the errors of a failed build under its branch:

```
  broken @<commit>: the build failed
    aula check failed:
    …<the end of the output of aula check>
```

| Line | Means |
| --- | --- |
| `<step> failed:` | The step that failed. The steps after it did not run. |
| The lines below it | The output of the command (stdout and stderr). The app keeps the last 20,000 characters; `…` at the start shows that it cut the output. |
| `the repository is in <language>: this app builds repositories in <language> …` (before the step) | The repository has another language than the app. This app cannot build it. |
| `the repository needs hosted files that this app does not have: …` (before the step) | The build asked for a voice file that the app does not have. You cannot fix it: give the error to the person, for the admin. |
| `the site of aula site is refused: <reason>` | The site did not pass the checks of an upload. The reasons are those of the table of [`upload`](#upload). |

To fix a build: run the failed command in your clone, fix the cause, commit and push. The new commit gets a new build. Run `aula check` before each push, so that most builds pass.

## Never do this

| Never | Why |
| --- | --- |
| Push to `main`, alone or with other branches | The app refuses the whole push: `! [remote rejected] HEAD -> main (main is protected: push a branch, then publish)`. |
| Publish a video that the person did not approve | The published link plays the new video for each viewer at once. |
| Show the git URL or the upload URL to the person, or write them into a file of the repository | They hold a token. Give the person only links of videos. |
| Give the person a link before its build passed | The link plays nothing. `show` refuses it. |
| Change a link, or add a query to it | `show` refuses each link that the app did not give. |
| Push a repository in another language than the app | Its build always fails. |
| Depend on the Internet in the build | The container has none. |
| Delete a repository or a branch for the person | No tool does it. The person does it in the web app. |
