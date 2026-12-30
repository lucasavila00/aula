# ADR 54: An issue or a comment closes only when someone says so

An issue is a request of a person: what must change in a published video. It is always on a sentence of one video. The person gets an answer. aula-cloud never closes an issue by itself, because it cannot know if a change answers it.

| Who | How | When it closes |
| --- | --- | --- |
| An agent | It puts the issue in the list of a draft, with the tool `fixes` | When the draft is published |
| A person | They press **Close** and write why | At once |

- **Each way names the issue and leaves an answer:** the draft, or a text. There is no "close all".
- **Nothing else closes it:** not a draft that changes or removes its paragraph, not a draft that deletes its video, and not a long time. A draft can show a warning, which never stops the publish.
- The page of a video has the list of its issues, below the video.
- **The tab Issues of a project has the issues of all its videos too,** open or closed, also when its paragraph or its video is gone. There is no list for all projects.
- The list of a draft is the work of the agent. A person does not change it.
- An issue is open or closed. It has no other state, no label and no assigned person.

## A comment on a draft

A comment on a draft is the talk about a change that is not published. It keeps its sentence as an issue does, and it closes at once.

| | Issue | Comment |
| --- | --- | --- |
| It is on | A sentence of a published video | A sentence of a video of a draft, or the whole draft |
| It keeps | The sentence, and the commit that the person watched | The same. With no sentence, only the commit |
| Answers | One, when it closes | Many, from people and agents |
| A person closes it | **Close**, with a reason | The same |
| An agent closes it | `fixes`: the publish of the draft closes it | `answer` with the commit that does it: at once |
| Open again | Never | Only a person |
| It stops a publish | No | Yes, while it is open |
| [Its agent took it back](55-an-agent-can-undo-only-its-own-action.md) | In no list | The same |

- **The place is data.** A page or an agent names the video, the sentence and the revision. The server reads the sentence from that revision and stores it. The text has only the words of the person.
- **The revision is the one that the person watched,** also when the draft has a newer one, and also when a newer one comes while the person writes. On the page of a draft, it is the revision whose videos the page shows, or the newest one when no revision is ready.
- **Nothing is stored again for a later revision.** Each page finds the sentence in the revision that it shows: the same sentence, another sentence in its place, or none. The same text is the same sentence, also after a move to another chapter. When the text is not there, the diff of the two revisions says what is in its place. When the revision that the person watched says the text two or more times, the diff is first: the text alone does not say which one the comment is about. The page of the draft and the tools use the newest revision that is ready.
- **The tab Comments of a draft has all its comments.** Below a video of the draft there are only the comments on this video, in the order of the video, and the number of the open ones on the other parts of the draft.
- **Nothing closes a comment by itself:** not a revision that changes or removes its sentence, and not the close of the draft. Nobody writes on a closed draft. A push opens the draft again, with its open comments.
