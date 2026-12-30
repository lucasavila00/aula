# Test aula-cloud on one computer

This page is for the person who wants to try aula-cloud with Claude Code before a real install. [`compose.yaml`](../../compose.yaml) starts the two servers of aula-cloud, a Postgres, an S3 server, a sign-in and a speech server. A script then adds two sample videos.

It is only for tests: the passwords and the secret are public, and only your computer can open the app. For a real install, refer to [Install aula-cloud with Docker](install.md).

## What you need

- Linux x64 with Docker Compose, on a CPU with AVX2 ([why](https://github.com/lucasavila00/kokoro-native-en#the-cpu-and-the-memory)).
- The ports 8787, 8082, 5432 and 7070, free.
- Git and Node 24.4 or later.
- A clone of this repository.
- [Claude Code](https://code.claude.com/docs), to make your own video.

## 1. Start it

In the folder of the clone:

```bash
docker compose up
```

The first start downloads the images and the voices. The app is ready when the log says `aula-cloud is ready at http://localhost:8787`.

## 2. Make the organization

1. Open `http://localhost:8787`, and sign in as `alice`, with the password `alice`.
2. In the menu of the profile, select **Install Admin Panel**. Turn on **People can make organizations** and **Organizations can add everyone who signs in**, and select **Save**.
3. Open `http://localhost:8787` again, select **Create organization**, and write the name `Acme` and the address `acme`. The sample videos need this address.
4. On the page **Settings** of the organization, choose **As Writer** in **Everyone who signs in joins**.

## 3. Watch the sample videos

In another terminal, in the same folder:

```bash
node packages/dev-scripts/cloud-sample.ts
```

The script waits for the app, adds one short video in two voices, and prints the link of each video and of their draft. The voices are Emma of the speech server and George of aula. The speech server is [`kokoro-native-en`](install.md#the-speech-server). If you run it again, it prints the same links.

Open the link of a video, and sign in:

| User | Password |
| --- | --- |
| `alice` | `alice` |
| `bob` | `bob` |

`alice` is the owner of the organization, and `bob` is a writer ([the roles](install.md#the-roles)).

All the projects are at `http://localhost:8787/acme`.

## 4. Connect Claude Code

```bash
claude mcp add --transport http --scope user aula-cloud-local http://localhost:8787/mcp
```

Then sign in:

1. Start `claude`, and type `/mcp`.
2. Select `aula-cloud-local`, then **Authenticate**.
3. In the browser, click **Allow**. If the page asks for it, sign in as `alice`.

## 5. Make a video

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
| `port is already allocated` | Stop the program that uses the port 8787, 8082, 5432 or 7070. |
| The app does not start | Read `docker compose logs kokoro-native-en`: the two servers wait for the speech server. |
| A build fails | Give the error to the agent. |

## Remove it

To stop it and keep the videos, use `docker compose stop`. This can take 30 seconds (`stop_grace_period`) when a build runs: the app first ends the sentences that it speaks. To start it again, use `docker compose up`.

To remove the containers **and all the videos**:

```bash
docker compose down --volumes
```

To remove the server from Claude Code:

```bash
claude mcp remove --scope user aula-cloud-local
```
