# Install aula-cloud with Docker

This page is for the person who runs the server of aula-cloud. An install is one Docker image, one settings file, one secret and two volumes.

## What you need

| Part            | What it must be                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| A computer      | Linux x64 with Docker. Each build can use 4 GiB of memory.                                                    |
| Two host names  | One for the app and one for the media, for example `videos.example.com` and `media.example.com`.              |
| A proxy         | It has the TLS certificates of the two host names, and sends their requests to the server.                    |
| An OIDC issuer  | The sign-in of your company, for example Keycloak.                                                            |
| A speech server | It speaks the cloud voices of Phonon. We do not publish it: refer to [The speech server](#the-speech-server). |

The server must reach these addresses:

| Address                                                                                  | For                                                                |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| The URL of the app                                                                       | A build downloads its voice files from the app, as a browser does. |
| The issuer                                                                               | The sign-in.                                                       |
| The speech server                                                                        | The audio of the videos.                                           |
| `registry.npmjs.org`                                                                     | The packages of a repository, and the player.                      |
| `github.com`, and the hosts to which it redirects a download                             | The `aula` program of each version.                                |
| aula's CDN: the constant `HOSTED_ORIGIN` in [`lib.rs`](../../crates/aula-cdn/src/lib.rs) | The voice files and the music.                                     |

## Install it

1. Make a client for the app at your issuer. [The OIDC issuer](#the-oidc-issuer) has its settings.
2. Start a [speech server](#the-speech-server).
3. Copy [`aula-cloud.jsonc`](../../crates/aula-cloud-server/example/aula-cloud.jsonc), and change [the settings](#the-settings).
4. Put the secret of the client in the environment variable `OIDC_CLIENT_SECRET`.
5. Start the server. Use the version of [a release](https://github.com/lucasavila00/aula/releases), without its `v`:

   ```bash
   docker network create aula-cloud
   docker run --detach --name aula-cloud --restart unless-stopped \
     --network aula-cloud --publish 127.0.0.1:8787:8787 --env OIDC_CLIENT_SECRET \
     --volume ./aula-cloud.jsonc:/etc/aula-cloud/aula-cloud.jsonc:ro \
     --volume aula-cloud-data:/data --volume aula-cloud-builds:/builds \
     ghcr.io/lucasavila00/aula-cloud:<version>
   ```

6. Set up [the proxy](#the-two-origins-and-the-proxy).
7. Read the log with `docker logs aula-cloud`. The server is ready when it says `aula-cloud is ready at <app>`. A setting that is not correct stops the server, and the log says which one.

To check that GitHub built the image from this repository:

```bash
gh attestation verify oci://ghcr.io/lucasavila00/aula-cloud:<version> --repo lucasavila00/aula
```

To connect Claude Code, use the URL of the app and `/mcp`. Another MCP client takes the same URL:

```bash
claude mcp add --transport http aula-cloud https://videos.example.com/mcp
```

## The OIDC issuer

The issuer is only the sign-in. The web app and the MCP clients sign in with one client at the issuer. The issuer decides who can sign in. There are no roles: each person who signs in can use each page and each tool.

| Setting of the client | Value                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Its id                | The setting `clientId`                                                                                               |
| Its secret            | `OIDC_CLIENT_SECRET`                                                                                                 |
| Flow                  | The authorization code, with PKCE (`S256`)                                                                           |
| Redirect URI          | `<app>/callback`                                                                                                     |
| Scopes                | `openid` and `offline_access`                                                                                        |
| Refresh tokens        | On: an MCP client stays signed in for 30 days.                                                                       |
| Access token          | A JWT that is for the app: its `aud` is `<app>` or the id of the client, or its `client_id` is the id of the client. |

A session of the web app ends when the access token of the issuer ends.

In Keycloak, make one client in the realm of `issuer`:

| Setting                  | Value                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| Client authentication    | On                                                                                                        |
| Flow                     | The standard flow, with PKCE (`S256`)                                                                     |
| Redirect URI             | `<app>/callback`                                                                                          |
| Post logout redirect URI | `<app>/`                                                                                                  |
| Mapper                   | A mapper of the type _Audience_ with `<app>` as its _Included Custom Audience_, added to the access token |

## The settings

The server reads the file one time, when it starts. Each setting is necessary.

| Setting                            | What it is                                                                                                  |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `app`                              | The URL of the app. The MCP server is at `<app>/mcp`.                                                       |
| `media`                            | The URL of the media: a second host name. The code of a video runs there, so that it cannot act as the app. |
| `issuer`                           | The URL of the OIDC issuer, as its discovery document gives it.                                             |
| `clientId`                         | The client of the app at the issuer.                                                                        |
| `language`                         | The language of the videos. It must be `en`: aula-cloud supports only English for now.                      |
| `speech`                           | The URL of the speech server.                                                                               |
| `limits.buildsPerPersonPerHour`    | The builds that one person starts in one hour. A retry is a build too.                                      |
| `limits.buildsAtOnce`              | The builds that run at the same time. The next build waits.                                                 |
| `limits.tokensPerPersonPerHour`    | The git write tokens that one person gets in one hour, from the MCP tool `remote`.                          |
| `limits.toolCallsPerPersonPerHour` | The MCP tool calls of one person in one hour.                                                               |
| `data`                             | The folder of the volume `data` in the container. Keep `/data`.                                             |
| `builds`                           | The folder of the volume `builds` in the container. Keep `/builds`.                                         |

Each limit is a whole number of 1 or more.

The secret is not in the file. The server reads it from the environment variable `OIDC_CLIENT_SECRET`, and does not start without it. After a change of the secret, each person signs in again in their MCP clients.

## The two origins and the proxy

The server listens on one port, 8787, with HTTP. It gives the media when the `Host` header of a request is the host of `media`, and the app when it is another host.

So the proxy must:

- send the two host names to the same port;
- keep the `Host` header of the request;
- accept large requests: a git push can have the pictures and the recordings of a video.

An example for nginx, without the lines of the certificates:

```nginx
server {
  listen 443 ssl;
  server_name videos.example.com media.example.com;
  client_max_body_size 0;
  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $http_host;
    proxy_request_buffering off;
    proxy_read_timeout 300s;
  }
}
```

## The speech server

The speech server is another program: [`phonon-native-en`](../../crates/phonon-native-en/README.md). **We do not publish it, as a file or as an image.** Build it from the source of the release. Its page has the command, the arguments and the CPU that it needs.

- Set `speech` to its URL, for example `http://phonon-native-en:8080`. The container of aula-cloud must reach this URL: `localhost` is the container itself.
- It has no authentication. Keep it in a private network.

The server of aula-cloud starts without a speech server. Then this is what works:

| Part                                                               | Without a speech server                                                          |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| The sign-in, the web app, MCP and git                              | They work.                                                                       |
| A video that has a build that passed                               | It plays, with its audio.                                                        |
| A build with a voice of aula only, `cloud-aula/george`             | It passes.                                                                       |
| A build with a new sentence in a voice of Phonon                   | It fails at the step `narration`. Start the speech server, then retry the build. |
| A build in which each sentence has its audio from an earlier build | It passes.                                                                       |

## The volumes and the backup

| Volume   | What it has                                                                          | Backup                 |
| -------- | ------------------------------------------------------------------------------------ | ---------------------- |
| `data`   | The database and the git repositories of the projects. Nobody can make them again.   | Each day, for example. |
| `builds` | The sites, the players, the audio and the `aula` programs. A build makes them again. | Not necessary.         |

The server runs as the user 1000. A Docker volume has the correct owner. If you use a folder of the computer in its place, give the folder to the user 1000.

Only one server can use the volumes.

To make a backup, stop the server, copy the volume, and start the server:

```bash
docker stop aula-cloud
docker run --rm --volume aula-cloud-data:/data:ro --volume "$PWD:/backup" \
  alpine tar -czf /backup/aula-cloud-data.tar.gz -C /data .
docker start aula-cloud
```

If your disk can make a snapshot of the whole volume at one moment, the server can continue to run. Do not copy the files of a server that runs.

To put a backup back, copy it into an empty volume before you start the server:

```bash
docker run --rm --volume aula-cloud-data:/data --volume "$PWD:/backup:ro" \
  alpine tar -xzf /backup/aula-cloud-data.tar.gz -C /data
```

### When the volume `builds` is lost

No video plays until its commit is built again. Turn on **Code mode** in the profile menu, open **Builds**, open the newest build of each version or draft that you want to watch, and click **Retry**.

## Restore an archived project

An archived project is hidden, and its git repository and its files stay. To show it again, stop the server, delete its row of the database, and start the server:

```bash
docker stop aula-cloud
docker run --rm --volume aula-cloud-data:/data alpine sh -c \
  "apk add --no-cache sqlite && sqlite3 /data/aula-cloud.sqlite \"DELETE FROM archived_repositories WHERE repository = '<project>'\""
docker start aula-cloud
```

## Update to a new version

1. Make a backup of the volume `data`.
2. Read the notes of [the release](https://github.com/lucasavila00/aula/releases). Until aula v1, a release can ask for new, empty volumes.
3. Compare your settings file with the [`aula-cloud.jsonc`](../../crates/aula-cloud-server/example/aula-cloud.jsonc) of the release. The server does not start with a setting that is missing or that it does not know.
4. Stop and remove the container. Then start the new version, with the same volumes:

   ```bash
   docker stop aula-cloud
   docker rm aula-cloud
   ```

The new version changes the tables of the database when it starts. To go back to the old version, put back the backup.

The app does not answer during the change. A build that runs gets the state `stopped`: retry it.
