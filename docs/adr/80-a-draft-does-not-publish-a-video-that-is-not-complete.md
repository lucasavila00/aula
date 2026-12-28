# ADR 80: A draft does not publish a video that is not complete

A video is **not complete** when it has an open move: a `show` with no animation yet. The picture then stands still while the voice speaks. A person can want to hear such a script before the agent makes the pictures. A person who watches a published video must not get it.

- A draft with a video that is not complete builds, plays and takes comments.
- **Publish** refuses a draft that adds or changes a video that is not complete. A video is changed when its text file is another one than in the newest version, as in the section Changes.
- A video that is the same as in the newest version does not stop a publish. So a person who corrects one word in another video can publish.
- A project with no version has no video to compare with: each video that is not complete stops the publish.
- The tool `export` refuses a video that is not complete, as `aula export` does.
- To complete a video, the agent gives each open `show` its move, or writes `(() => {})` when the picture must hold.
- Warnings do not stop a publish.

The text file of the video says it ([the files of a build](../contracts/stored-data.md#the-files-of-a-build)): it has each open move. No column and no other file has a copy.
