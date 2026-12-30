# ADR 76: aula has built-in settings on a computer, and aula-cloud has a config and settings

aula has three kinds of files, and the settings of aula-cloud in Postgres. Each one answers another question:

| File | It says | Who writes it |
| --- | --- | --- |
| `aula.json` | What the project is: its videos, its theme, its language | The author of the videos. It is in git. |
| `~/.config/aula/config.jsonc` | How aula works on this computer | The person who uses the computer |
| `aula-cloud-bff.jsonc` and `aula-cloud-git-build.jsonc` | **The config:** what a server needs to start and to run on its computer | The person who runs the install |
| The table `settings` of Postgres | **The settings:** what people can do in this install | An [admin of the installation](65-the-roles-in-an-organization.md#an-admin-of-the-installation), in the admin panel |

- **A setting of a computer is never in `aula.json`.** Two people with the same project can have different disks.
- **On a computer, nothing is required.** With no file, or with no entry for a setting, the built-in value counts. A person installs aula and makes a video, with no setup.
- **In aula-cloud, a value is config or a setting, and has one place.** It is config when a server needs it before it can read the database, or when it depends on the computer: the URLs, the bucket, the folders, the memory and the admins of the installation. It is a setting when an admin changes it while the servers run: the limits of a person and what people can do. A setting in a config file is an error that names the page.
- **In aula-cloud, each value of the config is required.** The code has no built-in value for one. The person who runs the install sees it in the file, and an update never changes it without them. When a value is missing, the server does not start, and the error names it.
- **The settings always have a value.** The migration that adds one gives its first value, which is the same for each install.
- **A secret is an environment variable.** It is in no file and not in Postgres.
- **What an install does not have is not in its config.** With no `speechServers`, there is no speech server.
- **In aula-cloud, each server has its own file, with only the values that it uses.** For a value of the other server, the error names the file that has it. The frontend server writes what the two servers need in Postgres, at each start: the URL of the app, the language and the bucket. The git + build server waits for it. When it changes, that server stops, and starts again with the new values. Only `databaseUrl` is in the two files.
- **A wrong value is an error in each place.** The error names the file and the value, or the field of the page. aula never uses a built-in value in the place of a wrong one.
- **A value that the settings file of a computer and the config of aula-cloud have is the same in both:** its name, its form and its rules. The code has one type for it.
