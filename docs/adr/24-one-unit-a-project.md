# ADR 24: A project is the one unit of aula, on a computer and in aula-cloud

## Decision

A project is a folder with `aula.json`, with all its rules: its entry module, its theme, its language, its aula-cloud install (`cloud`), its kit and its videos. aula has no other name for it. In aula-cloud, one git repository is one project, with `aula.json` at its top. aula-cloud adds no shape of its own.

| aula-cloud shows | It is |
| --- | --- |
| A project | One folder with `aula.json` |
| Its playlists | Each playlist of an `AulaLibrary`, or the one `AulaPlaylist` |
| A video | A video of a playlist, or the one `AulaVideo` of the project |

The web app calls a branch other than `main` a **draft** ([ADR 31](31-cloud-git-owns-the-work.md)). It shows a project as its site shows it: its playlists and their videos, in the order of the entry module. The home page lists the projects.

## Why

A project already has a format, a check (`aula check`) and a site (`aula build`). If aula-cloud had a different unit, it would need its own rules and its own view, and a project that works on a computer could fail in aula-cloud.
