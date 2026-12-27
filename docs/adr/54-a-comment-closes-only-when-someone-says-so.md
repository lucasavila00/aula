# ADR 54: An issue closes only when someone says so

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

A comment on a draft is not an issue: it is the talk about a change that is not published. The tools and the database call it a thread, with its answers. It closes in the same way, and at once: a person writes why, or an agent names the thread and the commit that does what it asks. An open thread stops the publish of its draft. An open issue on the published video does not.
