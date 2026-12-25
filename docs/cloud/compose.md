# Test aula-cloud on one computer

This page is for the person who wants to try aula-cloud with Claude Code before a real install. [`compose.yaml`](../../compose.yaml) starts the server, a sign-in and a speech server. A script then adds two sample videos.

It is only for tests: the password and the secret are public, and only your computer can open the app. For a real install, refer to [Install aula-cloud with Docker](install.md).

## What you need

- Linux x64 with Docker Compose. The kernel is Linux 6.12 or later with Landlock on, so that each build stays in its own folders ([ADR 45](../adr/45-files-of-the-cli-and-the-cloud.md#the-two-layers)); without it the server does not start, and its log names the kernel. The CPU must have AVX2.
- The ports 8787 and 8080, free.
- Git and Node 26.
- A clone of this repository.
- [Claude Code](https://code.claude.com/docs), to make your own video.

## 1. Start it

In the folder of the clone:

```bash
docker compose up
```

The first start downloads the images and the voices. The app is ready when the log says `aula-cloud is ready at http://localhost:8787`.

## 2. Watch the sample videos

In another terminal, in the same folder:

```bash
node packages/dev-scripts/cloud-sample.ts
```

The script waits for the app, adds one short video in two voices, and prints the link of each video and of their draft. The voices are Hugh of Phonon and George of aula. If you run it again, it prints the same links.

Open the link of a video, and sign in:

| User | Password |
| --- | --- |
| `alice` | `alice` |
| `bob` | `bob` |

`alice` is an admin of the app, and `bob` is not ([the levels](install.md#the-levels)).

All the projects are at `http://localhost:8787`.

## 3. Connect Claude Code

```bash
claude mcp add --transport http --scope user aula-cloud-local http://localhost:8787/mcp
```

Then sign in:

1. Start `claude`, and type `/mcp`.
2. Select `aula-cloud-local`, then **Authenticate**.
3. In the browser, click **Allow**. If the page asks for it, sign in as `alice`.

## 4. Make a video

Start `claude` in a new, empty folder, and ask:

```text
Install aula: npx -y @beff/aula-cli@latest install
Then make a video of one minute about how a bicycle stays up.
Publish it with the MCP server aula-cloud-local.
```

The agent makes the video, pushes it as a draft, and gives you the link of the draft. Watch it, and click **Publish** on the page of the draft.

## 5. Ask for a change

In the same conversation:

```text
Make the first chapter shorter.
```

The agent pushes a new draft. Its page shows what changed.

## When something is wrong

| What you see | What to do |
| --- | --- |
| `port is already allocated` | Stop the program that uses the port 8787 or 8080. |
| The app does not start | Read `docker compose logs phonon-native-en`: the app waits for the speech server. |
| A build fails | Give the error to the agent. |

## Remove it

To stop it and keep the videos, use `docker compose stop`. To start it again, use `docker compose up`.

To remove the containers **and all the videos**:

```bash
docker compose down --volumes
```

To remove the server from Claude Code:

```bash
claude mcp remove --scope user aula-cloud-local
```
