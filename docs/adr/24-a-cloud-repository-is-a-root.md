# ADR 24: An aula-cloud repository is one root

## Decision

In aula-cloud, one git repository is one root: the folder with `aula.json`, at the top of the repository. It is the same root as on a computer, with all its rules: its entry module, its theme, its `base`, its language, its kit and its videos. aula-cloud adds no shape of its own.

| aula-cloud shows | It is |
| --- | --- |
| A repository | One root |
| Its playlists | The series of the root: each series of an `AulaLibrary`, or the one `AulaSeries` |
| A video | A video of a series, or the one `AulaVideo` of the root |

The web app shows a repository as the site of its root shows it: its playlists and their videos, in the order of the entry module. The home page lists the repositories.

## Why

A root already has a format, a check (`aula check`) and a site (`aula site`). If a repository were a different thing, aula-cloud would need its own rules and its own view, and a root that works on a computer could fail in aula-cloud.
