# ADR 47: an install of aula-cloud has one language

## Decision

An install has one language: `videoLanguage` of its settings. All its repositories and all the voices that it makes have this language.

The `language` of `aula.json` is still the language of the videos of a repository ([ADR 24](24-one-unit-a-repository.md)). It must be the language of the install.

For now, the only language is English (`en`), because its speech server speaks only English.

## The checks

| When | What is wrong | What happens |
| --- | --- | --- |
| The server starts | `videoLanguage` of its settings is not English | The server does not start. |
| A build starts, before its packages are installed | `language` of `aula.json` is not the language of the install | The build fails. |

Each error says what is wrong and which value to set.

## Why

- One language keeps the settings, the list of the voices and the instructions for the agents simple.
- A wrong language stops at once: a person does not wait for a build that cannot pass.

## Consequences

- A company with videos in two languages has two installs.
- Another language needs a speech server with its voices.
