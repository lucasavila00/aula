# ADR 54: a comment closes only when someone says so

## Decision

A comment stays open until a person or an agent says that this comment is done. aula-cloud never closes a comment by itself.

| Who      | How                                                                                        | When it closes              |
| -------- | ------------------------------------------------------------------------------------------ | --------------------------- |
| An agent | It calls the MCP tool `fixes` of a draft with the ids of the comments that the draft fixes | When the draft is published |
| A person | They press **Close** on the comment and write why                                          | At once                     |

Each way names the comment, and each way leaves an answer: the draft that fixes the comment, or the text of the person who closed it. A person cannot close a comment with no text.

There is no "close all", and no guess from the text of a commit or from a change of the video.

The list of a draft is the work of the agent. On the page of a draft, a person does not change the list: they press **Ask agent**, and get a prompt for their agent.

## Nothing else closes a comment

| What happens                                                         | The comment                                                  |
| -------------------------------------------------------------------- | ------------------------------------------------------------ |
| A draft changes or removes the paragraph of the comment               | Stays open. The draft shows a warning, and can be published. |
| A draft deletes the video, and is published                          | Stays open                                                   |
| A draft that has the comment in its list is closed and not published | Stays open                                                   |
| A long time goes by                                                  | Stays open                                                   |

## A comment on a draft

A person also writes comments on a draft, before the publish. The MCP tools and the database call such a comment, with its answers, a thread. It closes in the same way: a person closes it with a text, or an agent closes it with the commit that does what the thread asks. The agent names the thread and the commit. Nothing else closes a thread, and it closes at once.

The tab **Comments** of a draft has one list with both kinds: the comments on the draft, and the comments on the published video that the draft closes or whose paragraph it changes or removes. Below a video of the draft, the list also has the other open comments on the published video. Only an open comment on the draft stops the publish.

## Example

Bruno writes a comment: "Too fast. Show year three too." An agent rewrites that part of the video in a draft, and the paragraph of Bruno is not there any more. The agent does not put the comment in its list.

The draft is published. The comment stays open, because nobody said that it is done: maybe the video is still too fast. A person reads it, presses **Close** and writes "The new part is slow enough", or the next draft fixes it.

## Why

- **A comment is a request of a person.** They get an answer: the draft, or a text. If a comment closes by itself, the person thinks that someone answered it.
- **aula-cloud cannot know if a change answers a comment.** It can only see that the text changed.
- **An open comment costs little.** A comment that closed by mistake is lost, because nobody looks for it.

## Consequences

- aula-cloud keeps the version that closed a comment, or the person who closed it and their text. The page of the video shows it: a button shows the closed comments, each with this answer. The page of the project has those of the deleted videos.
- A warning can say that a comment needs attention. It never stops a publish, and it never closes the comment.
- Each open comment must be in a place where a person can find it, also when its paragraph or its video is gone.
- A new way to close a comment must name the comment and leave an answer.
