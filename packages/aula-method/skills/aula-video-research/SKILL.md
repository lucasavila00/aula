---
name: aula-video-research
description: Find and save the sources for a narrated explainer video in aula - search for a subject, open each source, and write one file of word-for-word extracts for each source, so that the writer and the reviewer can read them. Use when asked to research a subject for an aula video, or to find sources for one. aula-video follows this skill first when a request gives a subject and no sources. It writes no script.
---

# Research a video with aula

This skill finds the sources for one video and saves them as files. It writes no script. When there is a project skill, read it first. [METHOD.md](../../METHOD.md) (`node_modules/@beff/aula-method/METHOD.md` in a project) has the other assets of a video and their checks.

**Input**: a subject. Optional: the questions that the video must answer, and the sources that the person already has.

**Output**: the folder `notes/<video>/`, where `<video>` is the folder name of the video. A project skill can give a different place for the sources (refer to [How a project adds to the skills](../../METHOD.md#how-a-project-adds-to-the-skills)). The folder has one Markdown file for each source, with a short name in lower case and hyphens. There is no index file and no brief file: the list of the files is the index, and the request is the brief.

Each file has this format:

```markdown
# <the title of the source>

- URL: <the address that the agent opened>
- By: <the author or the publisher>
- Date: <the date of the source, or "not given">
- Read: <the date of the fetch>

## Extracts

> <a passage of the source, word for word>

> <the next passage>
```

A file has only extracts. It has no summary, no comment and no fact from the agent. A paragraph names the file in its `sources`, as it names any file, and `aula check` checks that the path is a file.

When the agent has no tool to search or to fetch, stop. Tell the person, and ask for the sources. Do not continue from memory.

## The steps

1. Write the questions that the video must answer. A video is four to six minutes (Scripts 8), so the list is short: the central object, how it works, and the numbers and names that the pictures need.
2. For each question, search, and open each source with the fetch tool of the agent. Use the web tools that the agent has. Prefer the primary source (the paper, the specification, the report) to a page that tells about it.
3. Write one file for each source that answers a question. Copy only the passages that the video can use, not the full page.
4. Stop when each question has a source. When two searches find no source for a question, the question is a gap. Do not search more.

How much to research is not a setting. The stop rule of step 4 is the only limit, at each effort level.

## The exit

- `ls notes/<video>/` lists one file or more, and each file has its `URL` and one extract or more.
- Each file comes from a fetch that the agent made in this run. The report has one line for each file: its path, its URL and the question that it answers.
- The report lists each gap: a question with no source.

The skill ends with this report. There is no approval step. When the person asked for the research alone, they read the files and then ask for the video.

## Do not

- Do not write or change a video module or a chapter module. Write no script, no chapter list and no storyboard.
- Do not write a claim that you did not read in an opened source. A result line of a search is not a source. A fact that you know is not a source.
- Do not change the words of an extract, or join two passages into one.
- Do not write a URL that you did not open. When a fetch fails, do not use the source, and say so in the report.
- Do not fill a gap. A gap goes to the person. The script then leaves the claim out (Scripts 2).
- Do not read an effort level. The brief gives none, and the work is the same at each level.
