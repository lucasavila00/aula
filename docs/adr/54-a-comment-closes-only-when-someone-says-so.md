# ADR 54: A comment closes only when someone says so

A comment is a request of a person, and the person gets an answer. aula-cloud never closes a comment by itself, because it cannot know if a change answers it.

| Who | How | When it closes |
| --- | --- | --- |
| An agent | It puts the comment in the list of a draft, with the tool `fixes` | When the draft is published |
| A person | They press **Close** and write why | At once |

- **Each way names the comment and leaves an answer:** the draft, or a text. There is no "close all".
- **Nothing else closes it:** not a draft that changes or removes its paragraph, not a draft that deletes its video, and not a long time. A draft can show a warning, which never stops the publish.
- Each open comment is in a place where a person can find it, also when its paragraph or its video is gone.
- The list of a draft is the work of the agent. A person does not change it.

## A comment on a draft

The tools and the database call it a thread, with its answers. It closes in the same way, and at once: a person writes why, or an agent names the thread and the commit that does what it asks. An open thread stops the publish of its draft. An open comment on the published video does not.
