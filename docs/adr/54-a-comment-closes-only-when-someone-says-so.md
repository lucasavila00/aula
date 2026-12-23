# ADR 54: a comment closes only when someone says so

## Decision

A comment stays open until a person or an agent says that this comment is done. aula-cloud never closes a comment by itself.

| Who      | How                                                                             | When it closes              |
| -------- | ------------------------------------------------------------------------------- | --------------------------- |
| An agent | It calls the MCP tool `fixes` with the ids of the comments that its draft fixes | When the draft is published |
| A person | On the page of the draft, they put the comment in the same list                 | When the draft is published |
| A person | They press **Close** on the comment                                             | At once                     |

Each way names the comment. There is no "close all", and no guess from the text of a commit or from a change of the video.

## Nothing else closes a comment

| What happens                                                         | The comment                                                  |
| -------------------------------------------------------------------- | ------------------------------------------------------------ |
| A draft changes or removes the sentence of the comment               | Stays open. The draft shows a warning, and can be published. |
| A draft deletes the video, and is published                          | Stays open                                                   |
| A draft that has the comment in its list is closed and not published | Stays open                                                   |
| A long time goes by                                                  | Stays open                                                   |

## A thread of a draft

A thread is what a person writes about a draft on its page, before the publish. It closes in the same way: a person closes it with a text, or an agent closes it with the commit that does what the thread asks. The agent names the thread and the commit. Nothing else closes a thread, and it closes at once.

## Example

Bruno writes a comment: "Too fast. Show year three too." An agent rewrites that part of the video in a draft, and the sentence of Bruno is not there any more. The agent does not put the comment in its list.

The draft is published. The comment stays open, because nobody said that it is done: maybe the video is still too fast. A person reads it and presses **Close**, or the next draft fixes it.

## Why

- **A comment is a request of a person.** If it closes by itself, the person thinks that someone answered it.
- **aula-cloud cannot know if a change answers a comment.** It can only see that the text changed.
- **An open comment costs little.** A person can close it in one click. A comment that closed by mistake is lost, because nobody looks for it.

## Consequences

- aula-cloud keeps who closed a comment, or the version that closed it.
- A warning can say that a comment needs attention. It never stops a publish, and it never closes the comment.
- Each open comment must be in a place where a person can find it, also when its sentence or its video is gone.
- A new way to close a comment must name the comment.
