# Test aula-cloud on one computer

This page is for the person who wants to try aula-cloud with Claude Code before a real install. One command starts the server, a sign-in and a speech server, with [`compose.yaml`](../../compose.yaml).

It is only for tests: the password and the secret are public, and only your computer can open the app. [Install aula-cloud with Docker](install.md) is the page for a real install.

## What you need

- Linux x64 with Docker and Docker Compose. The CPU must have AVX2.
- The ports 8787 and 8080, free.
- A clone of this repository.
- [Claude Code](https://code.claude.com/docs), on the same computer.

## 1. Start it

In the folder of the clone:

```bash
docker compose up
```

The first start downloads the images and the voices (71 MB). The app is ready when the log says `aula-cloud is ready at http://localhost:8787`.

| Address | What it is |
| --- | --- |
| `http://localhost:8787` | The web app |
| `http://localhost:8787/mcp` | The MCP server |
| `http://127.0.0.1:8080` | Keycloak, the sign-in |

To test the server of your checkout, and not the released image:

```bash
pnpm install
pnpm build:cloud-image
AULA_CLOUD_IMAGE=aula-cloud docker compose up
```

## 2. Sign in to the web app

Open `http://localhost:8787` and sign in:

| User | Password |
| --- | --- |
| `alice` | `alice` |

The list of projects is empty.

## 3. Connect Claude Code

In another terminal:

```bash
claude mcp add --transport http --scope user aula-cloud-local http://localhost:8787/mcp
```

`--scope user` makes the server available in each folder. The name `aula-cloud-local` keeps it apart from a real aula-cloud that you use.

Then sign in:

1. Start `claude`, and type `/mcp`.
2. Select `aula-cloud-local`, then **Authenticate**.
3. The browser opens. Click **Allow**, and sign in as `alice` if the page asks for it.
4. `/mcp` now shows the server as connected.

## 4. Make a video

Start `claude` in a new, empty folder, and ask:

```text
Install aula: npx -y @beff/aula-cli@latest install
Then make a video of one minute about how a bicycle stays up.
Publish it with the MCP server aula-cloud-local.
```

The agent makes the video, pushes it, and waits for the build. Then it gives you the link. The video is also in the web app.

`aula.json` must name this install, or the build stops at the step `site`:

```json
"cloud": "http://localhost:8787"
```

The version of aula in the video must be a version on npm: a build installs it from there.

## 5. Ask for a change

Watch the video, and ask in the same conversation:

```text
Make the first chapter shorter, and publish it as a draft.
```

The web app shows the draft next to the version that is there.

## When something is wrong

| What you see | What to do |
| --- | --- |
| `port is already allocated` | Stop the program that uses the port 8787 or 8080. |
| The web app asks you to sign in again | The session of the test sign-in is 30 minutes. Sign in again. |
| The build fails at the step `narration` | The speech server is not ready. Read `docker compose logs phonon-native-en`, then retry the build. |
| The build fails at another step | Give the error to the agent. `docker compose logs aula-cloud` has the log of the server. |
| `/mcp` shows an error after you removed the data | Select the server in `/mcp`, clear its authentication, and authenticate again. |

## Stop it

```bash
docker compose stop
```

`docker compose up` starts it again with the same videos. To remove the containers **and all the videos and voices**:

```bash
docker compose down --volumes
```

To remove the server from Claude Code:

```bash
claude mcp remove --scope user aula-cloud-local
```
