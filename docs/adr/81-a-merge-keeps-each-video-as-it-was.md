# ADR 81: aula-cloud merges a new version when each video stays as it was

A draft can be published only when it has the newest version ([ADR 31](31-cloud-git-owns-the-work.md)). After a publish, the other open drafts do not have it. aula-cloud merges it into a draft by itself when no person has to review the result.

## The rule

> aula-cloud keeps a merge only when each video of the draft and of the new version is in it, the same as in the draft or the same as in the new version.

- **A video is its entry in `aula.json` and each file that it reaches through its imports.** The entry has the values that the video takes from its playlist and the project: the theme, the language, and whether a warning is an error. [The graph](16-one-graph-of-the-files.md) has the files. Each video reaches `package.json` and `package-lock.json`.
- **Else the agent merges `main`, and a person reviews the result.** This is also so when one side removed a video, or when git cannot merge the two.
- **A merge is a new revision of the draft**, by the person of its last revision, with its own build.

So a person who reviewed a video in the draft, or in the published version, saw it as it is in the merge.

## Examples

| The draft | `main` | Result |
| --- | --- | --- |
| Changes a chapter of video A | Changed a chapter of video B. Both import the kit | Merged |
| Changes a chapter of A | Changed a file of the kit that A reaches | Not merged |
| Changes chapter 1 of A | Changed chapter 2 of A | Not merged |
| A now imports `shared/lamp.ts` | Changed `shared/lamp.ts` | Not merged |
| Adds video C | Changed a chapter of B | Merged |
| Adds video C | Changed the theme or the language of the project, or the theme of the playlist of C | Not merged: the entry of C in the merge is that of no side |
| Moves video A to another playlist | Changed the theme of that playlist | Not merged: the same reason |
| Changes a chapter of A | Changed a file of `notes/` | Merged |
| Changes a chapter of A | Changed `package.json` or the lock file | Not merged |
| Adds a chapter to A | Added a chapter to B | Merged |
| Starts from an earlier commit of another draft, and changes B | Published that other draft, which changes A | Merged |
| Starts from the head of another draft | Published that head | Nothing to merge: the draft has the version |
| Changes A | Removed a video, or changed its `linkId` (A or another one) | Not merged: a video is gone |
| Changes A | Changed only the `localId` of B | Merged |
| Adds a video at the end of a playlist | Added a video at the same place | Not merged: git has a conflict |

## The algorithm

aula-cloud does this after each publish for each open draft, and after each build that passed for each open draft whose head it is. A push of a commit whose build passed already does it too.

1. Stop when the draft is not open, has the newest version, or its head has no build that passed.
2. git merges the head of the draft and the newest version into a tree, with the base that git finds. No ref moves. Stop at a conflict, or when the two have no common commit.
3. Read `aula.json` of the draft, of the new version and of the merge. Stop when one of them has an error: a `localId` that is there two times is an error.
4. Take the list of files of each video from the build of the draft and from the build of the new version. Stop when a video has no list.
5. For each video of the draft and of the new version: it is "as in the draft" when the merge has its [`linkId`](82-only-the-link-id-is-a-stable-reference.md), its entry is the same as in the draft, and no file of its list of the draft is different between the draft and the merge. "As in the new version" is the same test with the new version. Stop when a video is neither.
6. Write the merge commit: parents the head of the draft, then the version; person the committer of the head; message `Version <n> added`.
7. Move the branch, only when the draft is open and has the same head, and `main` is still that version. A push or a publish that came first wins, and nothing changes.
8. The new head is a revision with a build, as for a push. Its build calls step 1 again, which stops.

The build of each side has the list of the files of each video. The server compares the lists and reads `aula.json`. It reads no code.

## Why Publish does not merge

A version has the files and the build of a revision that a person could watch. A merge inside Publish makes files that have no build: the person waits for it after the click, and it can fail when the version is published already. So the merge comes first, as a revision, and Publish changes no file.

## The cost

Each publish starts a build for each open draft that gets the version. Close a draft that nobody needs.
