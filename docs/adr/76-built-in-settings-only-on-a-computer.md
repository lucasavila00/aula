# ADR 76: aula has built-in settings on a computer, and none in aula-cloud

aula has three files with settings. Each one answers another question:

| File | It says | Who writes it |
| --- | --- | --- |
| `aula.json` | What the project is: its videos, its theme, its language | The author of the videos. It is in git. |
| `~/.config/aula/config.jsonc` | How aula works on this computer | The person who uses the computer |
| `aula-cloud.jsonc` | How this install works | The person who runs the install |

- **A setting of a computer is never in `aula.json`.** Two people with the same project can have different disks.
- **On a computer, nothing is required.** With no file, or with no entry for a setting, the built-in value counts. A person installs aula and makes a video, with no setup.
- **In aula-cloud, each setting is required and written in the file.** The code has no built-in value for one. The person who runs the install sees all that it does in one file, and an update never changes it without them. When a setting is missing, the server does not start, and the error names it.
- **What an install does not have is not a setting.** With no `speechServerUrl`, there is no speech server.
- **A wrong setting is an error in both.** The error names the file and the setting. aula never uses a built-in value in the place of a wrong one.
- **A setting that both files have is the same in both:** its name, its form and its rules. The code has one type for it.
