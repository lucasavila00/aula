# ADR 24: A repository is the one unit of aula, on a computer and in aula-cloud

## Decision

A repository is a folder with `aula.json`, with all its rules: its entry module, its theme, its `base`, its language, its kit and its videos. aula has no other name for it. In aula-cloud, one git repository is one repository, with `aula.json` at its top. aula-cloud adds no shape of its own.

| aula-cloud shows | It is |
| --- | --- |
| A repository | One folder with `aula.json` |
| Its playlists | Its series: each series of an `AulaLibrary`, or the one `AulaSeries` |
| A video | A video of a series, or the one `AulaVideo` of the repository |

The web app calls a repository a **project**, and a branch other than `main` a **draft** (ADR 31). It shows a project as its site shows it: its playlists and their videos, in the order of the entry module. The home page lists the repositories.

## Why

A repository already has a format, a check (`aula check`) and a site (`aula site`). If aula-cloud had a different unit, it would need its own rules and its own view, and a repository that works on a computer could fail in aula-cloud. One name for one thing: the word "root" is not used for it.
