# Install aula-cloud with Docker

This page is for the person who runs aula-cloud. An install is two servers of aula-cloud, one Postgres and one S3 bucket. It has [organizations](#the-organizations): an organization has its projects and its people. A speech server is optional: it adds voices.

| | The frontend server | The git + build server |
| --- | --- | --- |
| Image | `ghcr.io/lucasavila00/aula-cloud-bff` | `ghcr.io/lucasavila00/aula-cloud-git-build` |
| What it does | The web app, the videos, MCP and the sign-in | The git repositories, the builds and the MP4 files |
| Port | 8787 | 8080 |
| Who reaches it | The proxy | Only the frontend server: keep it private |
| Copies | One or more | One |
| Volumes | None | `data` and `builds` |

Each release has the two images, with the same version.

To try it on your own computer first, with one command, refer to [Test aula-cloud on one computer](compose.md).

To install all of it on one VM for some friends, with one Compose file, refer to [Install aula-cloud on one VM](one-vm.md).

## What you need

| Part | What it must be |
| --- | --- |
| A computer | Linux x64 with Docker. [`limits.maxMemoryGigabytes` and `limits.buildsAtOnce`](#the-memory-of-the-server) say how much memory it needs. |
| A host name | For the app, for example `videos.example.com`. |
| A proxy | It has the TLS certificate of the host name, and sends its requests to the frontend server. |
| A Postgres | Version 18, for [the database](#postgres). |
| An S3 bucket | It is for [all that the builds make, and the files of the web app](#the-s3-bucket). |
| An OIDC issuer | The sign-in of your company, for example Keycloak. |
| [A speech server](#the-speech-server), or more than one | Optional. It speaks more voices than those of aula. |

The servers must reach these addresses:

| Address | Which server | For |
| --- | --- | --- |
| Postgres | The two | The database. |
| The S3 server | The two | The files that the viewers load. |
| The git + build server | The frontend server | Git, and the pages that read it. |
| The issuer | The frontend server | The sign-in. |
| The URL of the app | The git + build server | A build downloads its voice files from the app, as a browser does. |
| Each speech server | The git + build server | The list of its voices, and the audio of the videos. |
| npm: `npmRegistryUrl` of the config | The git + build server | The packages of a project, and the program of each version of aula. |
| aula's CDN: `cdnUrl` of the config | The frontend server | The voice files and the music. |
| `ssh.github.com:443` | The git + build server | Only for [the copies on GitHub](#the-copies-on-github-and-gitlab). |
| `altssh.gitlab.com:443` | The git + build server | Only for [the copies on GitLab](#the-copies-on-github-and-gitlab). |

## Install it

1. Make a client for the app at your issuer. [The OIDC issuer](#the-oidc-issuer) has its settings.
2. Make the network with `docker network create aula-cloud`, and start [Postgres](#postgres), [the S3 server](#the-s3-bucket) and, if you want more voices, a [speech server](#the-speech-server) in it.
3. Copy [`aula-cloud-bff.jsonc`](../../crates/aula-cloud-bff/example/aula-cloud-bff.jsonc) and [`aula-cloud-git-build.jsonc`](../../crates/aula-cloud-git-build/example/aula-cloud-git-build.jsonc), and change [the values](#the-config-files). In `installAdmins`, write your email: you are then [an install admin](#the-install-admins).
4. Put the secret of the client in the environment variable `OIDC_CLIENT_SECRET`, the output of `openssl rand -base64 32` in `TOKEN_SIGNING_SECRET`, the password of Postgres in `DATABASE_PASSWORD`, and the access key of the bucket in `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.
5. Start the two servers, in any order. Use the version of [a release](https://github.com/lucasavila00/aula/releases), without its `v`:

   ```bash
   docker run --detach --name aula-cloud-git-build --restart unless-stopped --stop-timeout 30 \
     --network aula-cloud \
     --env DATABASE_PASSWORD --env AWS_ACCESS_KEY_ID --env AWS_SECRET_ACCESS_KEY \
     --volume ./aula-cloud-git-build.jsonc:/etc/aula-cloud/aula-cloud-git-build.jsonc:ro \
     --volume aula-cloud-data:/data --volume aula-cloud-builds:/builds \
     ghcr.io/lucasavila00/aula-cloud-git-build:<version>
   docker run --detach --name aula-cloud-bff --restart unless-stopped --stop-timeout 30 \
     --network aula-cloud --publish 127.0.0.1:8787:8787 \
     --env OIDC_CLIENT_SECRET --env TOKEN_SIGNING_SECRET --env DATABASE_PASSWORD \
     --env AWS_ACCESS_KEY_ID --env AWS_SECRET_ACCESS_KEY \
     --volume ./aula-cloud-bff.jsonc:/etc/aula-cloud/aula-cloud-bff.jsonc:ro \
     ghcr.io/lucasavila00/aula-cloud-bff:<version>
   ```

6. Set up [the proxy](#the-proxy).
7. Read the two logs. When a server does not start, its log says why.

   | Command | The server is ready when the log says |
   | --- | --- |
   | `docker logs aula-cloud-git-build` | `aula-cloud-git-build is ready on the port 8080` |
   | `docker logs aula-cloud-bff` | `aula-cloud is ready at <app>` |

Then sign in with an email of `installAdmins`, and look at [the settings](#the-settings): select **Install Admin Panel** in the menu of your profile.

At its start, each server waits for Postgres, for 5 minutes at most. The frontend server then waits for the bucket, for 5 minutes at most. The git + build server waits for the frontend server for the same time: it gets a part of its config from it, through the database. It then waits for the bucket for only 30 seconds. After a stop, `--restart` starts it again, and it reads this config again. So Postgres, the S3 server and the two servers can start at the same time. The log says what the server waits for and why, for example:

```text
aula-cloud waits for the S3 bucket aula-cloud at http://s3:7070, for 5 min 0 s at most: HTTP 503
```

A wrong host in `databaseUrl`, a wrong `s3.endpointUrl` or a wrong `s3.bucketName` makes the server wait too: the reason is in this line. After this time, the server stops, and the log has the last reason. A wrong password of Postgres or a wrong access key of the bucket stops it at once.

The frontend server also runs when it cannot use the git + build server: the videos and the lists work, and what needs git says "Try again after 30 seconds." Its log says why, for example that their releases have different calls, or that they have different databases.

For the readiness probe of Kubernetes or a monitor, use `GET /health` of each server, on its port and with any `Host` header. It answers 200 when the server can read the database, and 503 when it cannot, or when the database does not answer in 2 seconds: the log then has the cause. The answer of the frontend server says nothing about the git + build server.

The frontend server answers only after the bucket has the files of its web app. The first start of a release puts about 4 MB there, which takes less than one second with an S3 server in the same network.

To check that GitHub built an image from this repository:

```bash
gh attestation verify oci://ghcr.io/lucasavila00/aula-cloud-bff:<version> --repo lucasavila00/aula
```

To connect Claude Code, use the URL of the app and `/mcp`. Another MCP client takes the same URL:

```bash
claude mcp add --transport http aula-cloud https://videos.example.com/mcp
```

The home page of the web app gives each person these steps, with **Connect your agent**. The setting **Ways to connect** says which steps it shows.

### A team of Claude

In a team of Claude, the owner of the team adds aula-cloud one time. Then each member only signs in. The owner does this:

1. Open [**Organization settings**, then **Connectors**](https://claude.ai/admin-settings/connectors). Select **Add**, then a custom connector.
2. Write the URL of the app and `/mcp`, for example `https://videos.example.com/mcp`.
3. Write the name **aula-cloud**, because the steps for the members use this name. Then select **Add**.

Then an install admin sets **Ways to connect** to the one of a team in [the settings](#the-settings). When some people have their own account of Claude, choose the two ways.

## The organizations

An organization has its projects and its members. A private project is only for the members of its organization. Each URL of a project starts with the address of its organization: `https://videos.example.com/acme/projects/finance`.

A new install has no organization. To make the first one:

1. Sign in as [an install admin](#the-install-admins), and select **Install Admin Panel** in the menu of your profile.
2. Turn on **People can make organizations**, and select **Save**.
3. Open the app, select **Create organization**, and write its name and its address. You are its [owner](#the-roles).

Two of [the settings](#the-settings) say how other people get an organization:

| Setting | What it does |
| --- | --- |
| **People can make organizations** | On: each person can make organizations with **Create organization**, and is the owner of what they make. Off: nobody can, also not an install admin. |
| **Organizations can add everyone who signs in** | On: the page **Settings** of an organization has **Everyone who signs in joins**. Its owner and its admins choose there the role that each person gets at the sign-in. Off: this setting is hidden and does nothing. |

An organization admin can also [add a person](#add-remove-and-leave).

Two installs that are possible:

| Install | **People can make organizations** | **Organizations can add everyone who signs in** | What a new person sees |
| --- | --- | --- | --- |
| A team | Off, after you made the organization of the team | On, and the organization has a role in **Everyone who signs in joins** | **Your organizations**, with the organization of the team |
| Open to anyone with a sign-in | On | Off | **Your organizations**, which is empty, with **Create organization** |

`<app>/` shows each organization of the person, with its 3 newest projects and their videos. An archived project is not there. The name of an organization opens the page with all its projects.

An address has 1 to 63 lowercase letters, digits, `-` and `_`, with a letter or a digit first. It cannot be the first part of a URL of the app, for example `app` or `login`.

The owner changes the name and the address on the page **Settings** of the organization. Each old address continues to work.

The limits, the speech servers and the queue of the builds are of the whole install.

## The OIDC issuer

The issuer is only the sign-in. The web app and the MCP clients sign in with one client at the issuer. The issuer decides who can sign in. [The roles](#the-roles) decide what a person can do.

| Setting of the client | Value |
| --- | --- |
| Its id | `oidcClientId` of the config |
| Its secret | The environment variable `OIDC_CLIENT_SECRET` |
| Flow | The authorization code, with PKCE (`S256`) |
| Redirect URI | `<app>/callback` |
| Scopes | `openid`, `email` and `offline_access` |
| Refresh tokens | On, for the scope `offline_access`. With no refresh token, nobody can sign in. |
| ID token | Its claim `email` has the email of the person. With no email, the person cannot sign in. |

aula-cloud asks the issuer one time each hour if a person still has access, with the refresh token. A person stays signed in while this token works. If you remove a person at the issuer, the person loses the access in one hour at most.

These settings of the refresh token say when a person signs in again:

| Setting | Value | In Keycloak | In Okta |
| --- | --- | --- | --- |
| The time with no use after which it ends | More than one hour | **Offline Session Idle** of the realm: 30 days, if you do not change it | The rule of the access policy: 7 days, if you do not change it |
| Its longest life | No limit, or the time after which each person must sign in again | **Offline Session Max Limited** of the realm: off is no limit | The rule of the access policy: no limit, if you do not change it |
| A new refresh token at each use | Off is better. When it is on and the server stops before it writes the new token, the person signs in again | **Revoke Refresh Token** of the realm: off | **Refresh Token** of the app: do not select **Rotate token after every use** |

After 90 days with no use of aula-cloud, a person signs in again, also when the refresh token still works.

In Keycloak, make one client in the realm of `oidcIssuerUrl`:

| Setting | Value |
| --- | --- |
| Client authentication | On |
| Flow | The standard flow, with PKCE (`S256`) |
| Redirect URI | `<app>/callback` |
| Post logout redirect URI | `<app>/` |

Each person must have the role `offline_access` of the realm: with no such role, Keycloak gives no refresh token.

With another `oidcIssuerUrl`, each person gets a new account: aula-cloud does not know that two issuers have the same person. To keep the accounts, change the rows of [`identities`](../contracts/stored-data.md#identities) in the database before you start the server: write the new issuer in `issuer`, and its id of the person in `subject`.

## The roles

A member of an organization has one role. It is for all the projects of the organization, and an agent has the role of its person. Each role can also do what the one above it can do:

| Role | What it can do |
| --- | --- |
| **Reader** | Watch all the videos and all the drafts, and write issues, comments and answers |
| **Writer** | Make projects, push, publish, close, start and stop runs, ask for MP4 files, and make [narration URLs](../adr/65-the-roles-in-an-organization.md#a-narration-url) |
| **Admin** | Archive a project and read an archived one, make a project public, [copy a project to GitHub and GitLab](#the-copies-on-github-and-gitlab), see the people of the organization, change a role, add and remove people, and choose if [everyone who signs in joins](#the-organizations) |
| **Owner** | Rename the organization, and transfer it to another member |

A role is for one organization: an admin of one organization is not an admin of another one. An organization admin changes a role on the page **People**. The change works at the next request of the person: they do not sign in again.

An organization has one owner, the person who made it. On the page **Settings** of the organization, the owner can transfer it to another member. The old owner is then an admin.

### Add, remove and leave

To add a person to an organization:

1. Tell the person the URL of the app. They sign in one time. aula-cloud sends no email.
2. An organization admin selects **Add person** on the page **People**, and gives the email and a role: Reader, Writer or Admin. The field suggests the emails of the people of the install, also of those in other organizations.

The person is a member at once. When nobody with this email signed in, the field says so. Capital letters make no difference.

An organization admin removes a member with **Remove** in the menu of the row. A member leaves on the page **Settings** of the organization. The owner cannot do this: they transfer the organization first.

The person has no access at their next request, also not with git, an agent or a narration URL. What they made stays. They come back only when an organization admin adds them, also when each person who signs in joins the organization.

### The install admins

`installAdmins` of the config names them: one email or more. Capital letters make no difference. To add or remove one, change the list and start the frontend server again.

An install admin has **Install Admin Panel** in the menu of their profile. It opens `<app>/-/install-admin-panel`:

| Page | What it shows |
| --- | --- |
| **Settings** | [The settings](#the-settings) |
| **Organizations** | Each organization: its name, its address, its owner, the number of its members, and the number of its projects that are not archived |
| **People** | Each person who signed in: their email, their organizations and their last sign-in |
| **Activity** | Each change of a setting or of an owner: who did it, and when |

To change the owner of an organization, choose another person in the column **Owner**. The person can be no member yet: they join. The old owner becomes an admin.

The right opens only this panel. It is not a role in an organization: an organization admin cannot open the panel, and an install admin sees no private project of an organization where they are not a member.

## The copies on GitHub and GitLab

aula-cloud can push the git repository of a project to github.com and to gitlab.com after each change. The copy has `main`, each draft and the archive of each draft. It is a backup, and a place to read the source. Nobody works in it.

An organization admin makes a copy on the page **Settings** of the project, in **Copies**:

1. Make an empty private repository on the host. Each person who can read it can read all the drafts.
2. Press **Copy to GitHub** or **Copy to GitLab**, write the name of the repository, for example `acme/finance`, and press **Make the key**. The project must have a version.
3. Add the key on the host:

   | Host | Where | What to select |
   | --- | --- | --- |
   | GitHub | **Settings**, **Deploy keys**, **Add deploy key** | **Allow write access** |
   | GitLab | **Settings**, **Repository**, **Deploy keys**, **Add new key** | **Grant write permissions to this key**, and no expiration date |

4. On GitLab, let the key push to `main`: **Settings**, **Repository**, **Branch rules**, `main`, **Allowed to push and merge**. GitLab protects `main` of each new project.
5. Press **Copy now**.

| Problem | What to do |
| --- | --- |
| The organization on GitHub does not permit deploy keys | Its owner permits them in **Settings**, **Member privileges**, **Deploy keys**. |
| A rule on GitHub protects `main` | Add **Deploy keys** to the bypass list of the rule. |
| The host refused a copy | The section **Copies** has the text of the host. Repair the cause, and press **Copy now**. aula-cloud does not push again by itself before the next change of the project. |
| A person pushed to the copy | The host refuses the next copy, and aula-cloud never deletes the commits of that person. Keep them in another place, put the branch back, and press **Copy now**. |
| A backup of `data` is stolen | It has the key of each copy. Delete the key on the host, remove the copy, and make it again. |

## The settings

An install admin changes the settings on the page **Settings** of [the Install Admin Panel](#the-install-admins). Each server uses a change in one minute at most, with no restart.

| Setting | The first value | What it is |
| --- | --- | --- |
| **Speech per hour**, **Speech per day** and **Speech per week** | $4, $10 and $30 | The most US dollars for the speech of one person, in all the organizations. [The limits in dollars](#the-limits-in-dollars) says what counts. |
| **Sentences per hour** | 3000 | The sentences that one person asks for with [narration URLs](../adr/65-the-roles-in-an-organization.md#a-narration-url), in all the organizations. The voices of aula count too. |
| **Builds per hour** | 30 | The runs of builds that one person starts, with a push or a retry. A run of an MP4 file does not count. |
| **Git tokens per hour** | 30 | The git write tokens that one person gets, from the MCP tool `remote`. |
| **Tool calls per hour** | 600 | The MCP tool calls of one person. |
| **Largest file in a push** | 50 MB | The largest file in a push. A push with a larger one is refused. Git keeps each file for ever, in the volume `data`. |
| **Media of a project** | 500 MB | The clips and the pictures of all the videos of one project together. A build with more fails. |
| **People can make organizations** and **Organizations can add everyone who signs in** | Off | [The organizations](#the-organizations). |
| **Ways to connect** | Claude | The steps that **Connect your agent** shows: each person adds the connector, or the owner of [a team of Claude](#a-team-of-claude) added it. With two, each one has a tab, in this order. |

Each value per hour, day or week is a limit of each person. Over it, the request is refused. The answer has the time to try again.

## The config files

Each server has its own file, with only what it uses. It reads the file one time, when it starts:

| Server | Its file |
| --- | --- |
| The frontend server | `aula-cloud-bff.jsonc` |
| The git + build server | `aula-cloud-git-build.jsonc` |

Each value is necessary, but not `speechServers`. A server does not start when a value is missing or wrong, or when its file has one of the other server or a setting of the Install Admin Panel. The error names the value and its place.

`databaseUrl` is in the two files: give it the same value. With two different databases, [what needs git does not work](#install-it).

The git + build server gets `appUrl` and `s3` from the frontend server, through the database. When you change one of them, start the frontend server again. In one minute at most, the git + build server sees the change. It stops in 30 seconds at most, and `--restart` starts it with the new values.

Before you change `s3`, stop the git + build server. Start it again after the frontend server. If it runs, a build that ends before it sees the change writes its files to the old bucket.

| Value | Which file has it | What it is |
| --- | --- | --- |
| `appUrl` | The frontend server | The URL of the app. |
| `databaseUrl` | The two | The URL of the database in [Postgres](#postgres), with its user and no password, for example `postgres://aula@postgres/aula-cloud-054`. |
| `s3.endpointUrl` | The frontend server | The URL of [the S3 server](#the-s3-bucket), for example `https://s3.eu-central-1.amazonaws.com`. |
| `s3.region` | The frontend server | The region of the bucket. |
| `s3.bucketName` | The frontend server | The name of the bucket. |
| `limits.buildsAtOnce` | The git + build server | The runs at the same time: of the builds and of the MP4 files. The next one waits. |
| `limits.maxMemoryGigabytes` | The git + build server | The most memory of one run, in GiB. It is a number of 1 or more. [The memory of the server](#the-memory-of-the-server) says how to choose it. |
| `limits.speechRequestsAtOnce` | The git + build server | The sentences that all the builds and [the narration URLs](../adr/65-the-roles-in-an-organization.md#a-narration-url) together ask of all [the speech servers](#the-speech-server) at the same time. The next one waits. |
| `limits.downloadDays` | The git + build server | The days that people can download [an MP4 file](#the-mp4-files). The rule of the bucket must have the same number. |
| `oidcIssuerUrl` | The frontend server | The URL of [the OIDC issuer](#the-oidc-issuer), as its discovery document gives it. |
| `oidcClientId` | The frontend server | The client of the app at the issuer. |
| `installAdmins` | The frontend server | The emails of [the install admins](#the-install-admins), for example `["maria@example.com"]`. |
| `gitBuildUrl` | The frontend server | The URL of the git + build server, for example `http://aula-cloud-git-build:8080`. |
| `cdnUrl` | The frontend server | The URL of aula's CDN, which has the voice files and the music. Keep the value of the example. |
| `dataFolder` | The git + build server | The folder of the volume `data` in the container. Keep `/data`. |
| `repositoriesFolderName` | The git + build server | The name of the folder of the git repositories in `dataFolder`, for example `repositories-054`. |
| `buildsFolder` | The git + build server | The folder of the volume `builds` in the container. Keep `/builds`. |
| `cache.speech` | The git + build server | The limits of [the folder](../contracts/stored-data.md#the-size-of-the-asset-cache) of the speech of the sentences, for example `{ "maxGigabytes": 10, "unusedDays": 90 }`. A file goes when no build used it for `unusedDays`. When the folder is larger than `maxGigabytes`, the files with the oldest last use go. |
| `cache.measured` | The git + build server | The same for the measures of the speech of the sentences. |
| `cache.check` | The git + build server | The same for the checks of the chapters. |
| `cache.draw` | The git + build server | The same for the drawings of the chapters. |
| `cache.mix` | The git + build server | The same for the final sounds of the chapters. |
| `cache.render` | The git + build server | The same for the videos of the chapters of the MP4 files. |
| `cache.sound` | The git + build server | The same for the sounds of the MP4 files. |
| `cache.packages` | The git + build server | The same for the npm packages of the projects. |
| `npmRegistryUrl` | The git + build server | The URL of npm, which has the packages of the projects and the program of each version of aula. It ends with `/`. Keep the value of the example. |
| `speechServers` | The git + build server | Optional: the name and the URL of each [speech server](#the-speech-server), for example `{ "kokoro": "http://kokoro-native-en:8080" }`. You select the name. The errors use it, and people who watch a video see it as **Provider** in **Info** of the player. With no `speechServers`, the install has only the voices of aula. |

Each limit of `limits` is a whole number of 1 or more. `maxMemoryGigabytes` can have a fraction. In `cache`, `maxGigabytes` is larger than 0, and `unusedDays` is a whole number of 3 or more: a file with a use in the last 2 days always stays.

### The memory of the server

The runs together use at most `limits.maxMemoryGigabytes` x `limits.buildsAtOnce`. The rest of the memory is for Postgres, the bucket and the two servers. Leave 4 GiB for them:

| The memory of the server | `limits.maxMemoryGigabytes` | `limits.buildsAtOnce` |
| --- | --- | --- |
| 8 GiB | 2 | 2 |
| 16 GiB | 2 | 4 |

The git + build server also speaks the voices of aula for the people with a [narration URL](../adr/65-the-roles-in-an-organization.md#a-narration-url). It uses only the memory that is more than `limits.maxMemoryGigabytes` x `limits.buildsAtOnce`: 400 MiB for the server and the models of the voices, and 150 MiB for each sentence that it speaks at the same time. With less, it speaks one sentence at a time.

The git + build server does not start when `limits.maxMemoryGigabytes` x `limits.buildsAtOnce` is more than the memory of the server or of its container. The error in its log has the numbers.

A run with less memory does less at the same time, so it is slower. These are measurements with 4 cores: a build of 27 short videos with no speech in the cache, and an export of a video of 8 minutes at 1080p and 60 fps.

| `limits.maxMemoryGigabytes` | The build | Its most memory | The export | Its most memory |
| --- | --- | --- | --- | --- |
| 1 | 98 seconds | 0.7 GiB | 10.7 minutes | 0.4 GiB |
| 2 | 40 seconds | 1.0 GiB | 5.6 minutes | 0.6 GiB |
| 4 | 30 seconds | 1.5 GiB | 5.6 minutes | 1.0 GiB |

aula ends a run that uses more than the limit, and the error names the limit. It looks every 5 seconds, so a run can use more for a short time.

### The names of the data

`repositoriesFolderName` is one name, with no `/`, and not `..`. The servers make the database and the folder when they do not exist. Change the name of the database and that of the folder together: they belong to [one set of data](#start-with-no-data).

The secrets are not in the file. A server reads them from its environment variables, and does not start without one of them:

| Environment variable | Which server | What it is |
| --- | --- | --- |
| `DATABASE_PASSWORD` | The two | The password of Postgres |
| `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` | The two | The access key of the bucket |
| `OIDC_CLIENT_SECRET` | The frontend server | The secret of the client at the issuer |
| `TOKEN_SIGNING_SECRET` | The frontend server | The secret of the install, with 32 characters or more. The keys of the sign-ins, the MCP clients, the cards and the links of the MP4 files come from it. |

Keep `TOKEN_SIGNING_SECRET`, and give the same one to each copy of the frontend server. After a change of it, each person signs in again and each MCP client connects again. A new secret of the client at the issuer signs nobody out.

The two servers know each other by a token in the database. They make it and read it themselves: you set nothing.

## The proxy

The frontend server listens on one port, 8787, with HTTP. The proxy must:

- send the requests of the host name of `appUrl` to this port;
- keep the `Host` header of the request;
- accept large requests: a git push can have the pictures and the recordings of a video.

An example for nginx, without the lines of the certificates:

```nginx
server {
  listen 443 ssl;
  server_name videos.example.com;
  client_max_body_size 0;
  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $http_host;
    proxy_request_buffering off;
    proxy_read_timeout 300s;
  }
}
```

### An install with a public project

Anyone with the link of a published video of an unlisted or a public project can watch it, with no sign-in. The server has no limit for these requests. Put a proxy or [a CDN](#a-cdn) with a rate limit by IP address in front of the host name.

### A CDN

A CDN is optional. Give it one rule for the whole host name: **cache each answer as its `Cache-Control` says.** Add no rule for a path.

| The CDN must | Why |
| --- | --- |
| Have no cache time of its own: a minimum of 0, and no time that replaces `Cache-Control` | With another time, one person can get the page of another person. |
| Send the full request to the server: each method, the `Host` header, the query, the cookies and `Authorization` | The sign-in, git and the MCP server need them. |

For example, do not use the policy `CachingOptimized` of CloudFront, which has a minimum time, or the setting "Ignore cache-control header" of Cloudflare.

The CDN keeps only files that anyone with their URL can get. It never keeps a page, or a file that needs a sign-in. When a public video becomes private, the CDN can keep its files for up to one year. A person who has the URL of such a file can still get it.

## Postgres

Start it in the network of aula-cloud, with the same `DATABASE_PASSWORD` as the two servers:

```bash
docker run --detach --name postgres --restart unless-stopped \
  --network aula-cloud --env POSTGRES_USER=aula --env POSTGRES_PASSWORD="$DATABASE_PASSWORD" \
  --volume aula-cloud-database:/var/lib/postgresql \
  postgres:18.7-alpine
```

- Its data is in the volume `aula-cloud-database`. Make [the backup](#make-a-backup) with `pg_dump`.
- This Postgres has no TLS. Keep it in a private network.
- You can use a Postgres 18 that you already have. The `sslmode` in `databaseUrl` of the config decides the TLS, for example `postgres://aula@db.example.com/aula-cloud-054?sslmode=verify-full`.
- The user of the URL needs the right to make a database (`CREATEDB`) only when the database does not exist. Without this right, make the database with this user as its owner. The servers wait for it, and their log says which database.

## The S3 bucket

The bucket has all that the builds make: the files and the texts of the videos, the errors, the warnings and the logs of the builds, the MP4 files, the players and the copies of the CDN files. It also has the files of the web app of each release that you started. Use the bucket of a cloud, or start an S3 server in the network of aula-cloud. This one is [Versity S3 Gateway](https://github.com/versity/versitygw):

```bash
docker run --detach --name s3 --restart unless-stopped \
  --network aula-cloud --env ROOT_ACCESS_KEY="$AWS_ACCESS_KEY_ID" --env ROOT_SECRET_KEY="$AWS_SECRET_ACCESS_KEY" \
  --volume aula-cloud-files:/data --entrypoint sh \
  versity/versitygw:v1.12.0 -c "mkdir -p /data/aula-cloud && exec versitygw posix /data"
```

- Its values in the config are `"endpointUrl": "http://s3:7070"`, `"region": "us-east-1"` and `"bucketName": "aula-cloud"`.
- aula-cloud does not make the bucket: the servers wait for it. The command above makes it.
- Keep the bucket private. Only the servers of aula-cloud read it, and the frontend server checks who can watch.
- The access key must be able to read and write the objects, and to list the bucket: with no `s3:ListBucket`, the frontend server does not start.
- aula-cloud never deletes an object. The bucket deletes only [the MP4 files](#the-mp4-files), after `limits.downloadDays`.

### The MP4 files

A person can download a video as an MP4 file: their agent gives [a link](../contracts/public-urls.md#the-link-of-an-mp4-file) in the chat, or they open the page **Downloads**. The file is in the bucket, in `downloads/`, and people can download it for `limits.downloadDays` of [the config](#the-config-files). Then aula-cloud shows it as expired. To delete the old files, give the bucket one lifecycle rule. **The rule must have the same number of days as `limits.downloadDays`:** when you change one, change the other one too.

| Setting of the rule | Value |
| --- | --- |
| Prefix | `downloads/` |
| Expiration | The number of `limits.downloadDays`, for example 7 days |

For example, with the AWS command line and 7 days:

```bash
aws s3api put-bucket-lifecycle-configuration --bucket aula-cloud --lifecycle-configuration \
  '{"Rules":[{"ID":"downloads","Status":"Enabled","Filter":{"Prefix":"downloads/"},"Expiration":{"Days":7}}]}'
```

- Add no rule for another prefix: the pages and the videos need the other objects.
- With no rule, all works, and the old files stay in the bucket. If your S3 server has no lifecycle rules, delete the old files of `downloads/` in another way.

The export runs `ffmpeg` in the git + build server. `ffmpeg` reads only files, and only the media types of aula. Its license is in [the programs of the image](#the-programs-of-the-image).

### A 4K file

aula-cloud exports up to 1080p and 60 fps. Its build server has the power for builds, not for 4K. For a larger file, a person or their agent runs `aula export <file.mp4> --resolution 2160` on another computer, with the source of the project. [The text of the MCP tool `export`](../../crates/aula-cloud-bff/src/mcp/export.txt) has the rule by which an agent chooses between its computer and aula-cloud, for each size.

A voice of aula-cloud also needs `--speech-server <url>`. The agent makes this [narration URL](../adr/65-the-roles-in-an-organization.md#a-narration-url) with the MCP tool `make_narration_url`.

A rented computer for this needs:

| Part | What to rent |
| --- | --- |
| CPU | 8 threads. The export needs no GPU. |
| Memory | 1 GB for each thread, and 8 GB or more |
| Programs | `ffmpeg` with `libx264` on the `PATH`, and [the Node version of aula](../../packages/aula-method/METHOD.md#set-up-a-project) |

The export makes at most one chapter (the intro too) for each thread at the same time, so a video with few chapters does not use many threads. Each chapter has its own `ffmpeg`, and can take 1.3 GB at 4K. aula counts 1.6 GB for it, and 0.4 GB more for each clip in the chapter. It starts only the chapters that fit together in `limits.maxMemoryGigabytes`. A longer video needs more time, not more memory.

These are measurements at 4K and 30 fps, on an AMD Ryzen 7 5700 (16 threads) with other work running. The speech was there already.

| The video | Threads | `ffmpeg` processes at the same time | Most memory, with `ffmpeg` | CPU time | Time | File |
| --- | --- | --- | --- | --- | --- | --- |
| 10 minutes, 13 chapters | 16 | 8 | 6.5 GB | 43 minutes | 9.5 minutes | 117 MB |
| 5 minutes, 6 chapters | 8 | 7 | 5.5 GB | 19 minutes | 5.3 minutes | 61 MB |
| 5 minutes, 6 chapters | 4 | 4 | 3.4 GB | 15 minutes | 5.1 minutes | 61 MB |

The other work took a part of the CPU, so the times do not show how much faster more threads are.

### The programs of the image

The image of the git + build server has `ffmpeg` 8.0 of Alpine Linux, which makes the MP4 files. It is a separate program: aula-cloud starts it as a process. This build of it has the license GPL 3.

| | Link |
| --- | --- |
| The license of FFmpeg | [LICENSE.md](https://github.com/FFmpeg/FFmpeg/blob/n8.0.1/LICENSE.md), and [the text of the GPL 3](https://github.com/FFmpeg/FFmpeg/blob/n8.0.1/COPYING.GPLv3) |
| The source of FFmpeg | [ffmpeg-8.0.1.tar.xz](https://ffmpeg.org/releases/ffmpeg-8.0.1.tar.xz) |
| How Alpine builds it | [APKBUILD](https://gitlab.alpinelinux.org/alpine/aports/-/raw/3.23-stable/community/ffmpeg/APKBUILD) |
| x264, the video encoder (GPL 2 or later) | [videolan.org](https://www.videolan.org/developers/x264.html) |

## The speech server

aula-cloud speaks [the voices of aula](../contracts/speech-server.md#the-voices-of-aula) itself, for example `aula/george`. A speech server gives it more voices: each HTTP server with [this API](../contracts/speech-server.md) is one. To use the voices of a provider that you pay, start a small server that calls the provider. It gives [the price of each voice and the cost of each sentence](../contracts/speech-server.md#the-cost) in US dollars.

[`kokoro-native-en`](https://github.com/lucasavila00/kokoro-native-en) is a free one, with 7 British voices, for example `kokoro/emma`. Use an x86-64 CPU with AVX2. Its README has [the memory that it needs](https://github.com/lucasavila00/kokoro-native-en#the-cpu-and-the-memory) and [the licenses](https://github.com/lucasavila00/kokoro-native-en#licenses) of the server and of its models. Start it in the network of aula-cloud:

```bash
docker run --detach --name kokoro-native-en --restart unless-stopped \
  --network aula-cloud --volume kokoro-voices:/voices \
  ghcr.io/lucasavila00/kokoro-native-en
```

- When it starts for the first time, it downloads its models and its voices into the volume ([the sizes](https://github.com/lucasavila00/kokoro-native-en#the-downloads)). The volume needs no backup.
- Set `limits.speechRequestsAtOnce` to the number of requests that the server, or the provider that you pay, permits at the same time.
- Add it to `speechServers`: `"speechServers": { "kokoro": "http://kokoro-native-en:8080" }`. The container of the git + build server must reach this URL: `localhost` is the container itself.
- A speech server has no authentication. Keep it in a private network.

An agent sees the voices and their prices with the MCP tool `voices`. To add a voice, change only the speech server.

### The limits in dollars

The speech server says what each new sentence costs. aula-cloud adds the costs of each person:

- A build counts for the person who started its run.
- A [narration URL](../adr/65-the-roles-in-an-organization.md#a-narration-url) counts for the person who made it.
- A sentence that the install has already costs nothing, and the voices of aula are free.

When the sum of one hour, of 24 hours or of 7 days reaches its limit, aula-cloud refuses the next push, the next retry of a build and the next sentence of a narration URL. The text has the limit, what the person used and the time to try again. A build that started always ends, so a person can go over a limit.

The page **Narration** of the web app shows a person how much of each limit they used, and what each of their sentences cost. An organization admin sees the sentences of all the people. The MCP tool `voices` says how many dollars the person has left.

### Move from one speech server to another

An install can use two or more speech servers at the same time. aula-cloud gives one list with all their voices, and asks for each sentence the server of its voice. So you can move the videos to other voices one at a time:

1. Add the new server to `speechServers`, and start the git + build server again. Keep the old one.
2. Change the voice of each video, and publish it.
3. Remove the old server from `speechServers`, and start the git + build server again. The published videos continue to play. A new build of a video that still has an old voice fails with the error `voice-not-on-server`.

Two servers cannot have a voice with the same `id`: aula-cloud then gives an error with the names of the two.

### When a speech server is stopped

aula-cloud keeps in memory the last list of voices of each server of `speechServers`. When one of them is stopped, this is what works:

| Part | With one speech server stopped |
| --- | --- |
| The sign-in, the web app, MCP and git | They work. The tool `voices` still gives the voices of the stopped server. |
| A video that has a build that passed | It plays, with its audio. |
| A build with only voices of aula | It passes. |
| A sentence of a voice of aula at a narration URL | The person gets it. |
| A build with a voice of a server that works | It passes. |
| A build with a voice of the stopped server | It passes when the install has all its sentences. If not, it stops at the step `build`, and the error names the server. Start the server, then retry the build. |

After a start of the git + build server, there is no last list. The tool `voices`, and each build with a voice of a speech server, then give an error that names the stopped server. Start it, or remove it from `speechServers`.

## The volumes and the backup

| Volume | What it has | Backup |
| --- | --- | --- |
| The volume of Postgres | The database. Nobody can make it again. | With `data`: the two are one backup. |
| `data` | The git repositories of the projects, and the keys of [their copies](#the-copies-on-github-and-gitlab). Nobody can make them again. | Each day, for example. |
| The bucket | All that the builds make, and the files of the web app. It is the only place of the published videos. | Make a backup, or use a bucket that keeps copies of its objects. After a loss, put it back. [The MP4 files](#the-mp4-files) need no backup. |
| `builds` | The sounds of the speech server, the speech, the npm packages of the projects, the voice and music files of aula, and the `aula` programs. The git + build server makes or gets them again. | Not necessary. With a provider that you pay, refer to [the cost of a lost volume](#the-cost-of-a-lost-volume). |

The two volumes are of the git + build server. It runs as the user 1000. A Docker volume has the correct owner. If you use a folder of the computer in its place, give the folder to the user 1000.

Only one git + build server can use the volumes. A second one on the same `data` does not start.

### The size of the volume `builds`

The server removes the speech, the times, the checks, the drawings, the final sounds, the parts of the MP4 files and the npm packages that no build or export used for a long time. `cache` of the config gives the largest size of each folder: 28 GB together in the example. It never removes the sounds of the speech server, the voice and music files or the `aula` programs, so the volume needs more space than this.

### The cost of a lost volume

aula-cloud asks the speech server for each sentence one time, for all the builds and all the [narration URLs](../adr/65-the-roles-in-an-organization.md#a-narration-url), and keeps its sound in the volume `builds`. When this volume is lost, the next build of each project asks for all the sentences of its videos again. With a provider that you pay, you pay again for each sentence of each project that is built again.

The page of a commit says how many new sentences the speech server spoke for its build, and what they cost.

The videos that have a build that passed play: their files are in the bucket.

## Kubernetes

| | The frontend server | The git + build server |
| --- | --- | --- |
| Kind | A `Deployment` | A `StatefulSet` |
| `replicas` | `2` or more: the app then answers during a deploy | `1`: only one server can use the volumes |
| Volumes | None | `/data` and `/builds`, with the access mode `ReadWriteOnce` |
| `Service` | The port 8787, for the ingress | The port 8080, with no ingress. `gitBuildUrl` has its URL. |
| Config file | A `ConfigMap`, at `/etc/aula-cloud/aula-cloud-bff.jsonc` | Another `ConfigMap`, at `/etc/aula-cloud/aula-cloud-git-build.jsonc` |
| Readiness probe | `GET /health` on the port 8787 | `GET /health` on the port 8080 |
| Liveness probe | None | None |

Do not add a liveness probe. `/health` answers 503 while Postgres does not work, and it does not answer while the server waits at its start. A restart does not help in these cases.

The strategy of an update and the grace period keep their defaults. After a change of a `ConfigMap`, start only its server again.

## A deploy

A deploy can come at any time. Deploy the same release to the two servers.

| The release | How |
| --- | --- |
| Changes the tables: its notes say it | Stop all the servers, then start the new ones. The app does not answer for a few minutes. An old server that starts again on the new tables stops with an error. |
| Does not change the tables | In any order. Replace the copies of the frontend server one at a time: a `Deployment` does this by default. Servers of two releases with the same calls work together during the deploy. |

A browser can load the page from a server of one release, and then ask a server of the other release for a file of the web app. Each server gives the files of the two releases, because the bucket has them. So a rolling update, the default of Kubernetes, works when the tables do not change.

| Server | What happens when it stops |
| --- | --- |
| The frontend server | It ends the requests that it started. A push that needs more than 30 seconds fails, and the agent runs it again. |
| The git + build server | It ends the runs, and the next server starts a new run of each build and download before those that wait. The next run of a build speaks only the sentences that the stopped build did not complete. |

Give each server 30 seconds to stop. That is the default grace period of Kubernetes, and `--stop-timeout 30` gives it to each `docker stop` of this page.

While the git + build server is stopped, or the releases of the two servers have different calls, what needs git says "Try again after 30 seconds." The videos and the lists work.

## Make a backup

The database and the git repositories must be of the same moment. To make a backup, stop the two servers, write the database to a file, copy the volume `data`, and start the servers. `aula-cloud-054` is the name of the database in your config:

```bash
docker stop aula-cloud-bff aula-cloud-git-build
docker exec postgres pg_dump --username aula --create --clean --if-exists aula-cloud-054 > aula-cloud-database.sql
docker run --rm --volume aula-cloud-data:/data:ro --volume "$PWD:/backup" \
  alpine tar -czf /backup/aula-cloud-data.tar.gz -C /data .
docker start aula-cloud-git-build aula-cloud-bff
```

To put a backup back, use the two files of the same backup. Stop the two servers, and copy `data` into an empty volume. The first command replaces the database:

```bash
docker exec --interactive postgres psql --username aula --dbname postgres --set ON_ERROR_STOP=1 < aula-cloud-database.sql
docker run --rm --volume aula-cloud-data:/data --volume "$PWD:/backup:ro" \
  alpine tar -xzf /backup/aula-cloud-data.tar.gz -C /data
```

An object of the bucket never changes. The bucket deletes only [the MP4 files](#the-mp4-files), after `limits.downloadDays`, and they need no backup. So the backup of the bucket can be of a later moment than that of the database, but not of an earlier one.

## Start with no data

An update keeps the data. Before aula v1, a release with a big change can need a start with no data: its notes say it. Write two new names in the config: that of the database (`databaseUrl`, in the two files) and that of the folder (`repositoriesFolderName`, in `aula-cloud-git-build.jsonc`). Keep the bucket and the volume `builds`: their files belong to no database. The old data stays next to the new data:

| | The database, in Postgres | The git repositories |
| --- | --- | --- |
| Old | `aula-cloud-054` | `/data/repositories-054/` |
| New | `aula-cloud-055` | `/data/repositories-055/` |

The folder `data` does not change, so its backup continues to work. Write the new name of the database in the command of [the backup](#make-a-backup).

| To do this | Do this |
| --- | --- |
| Start a new release with no data | Stop the old servers. Write two new names, and start the new release. |
| Go back | Stop the new servers. Write the two old names, and start the old release. The projects and their videos are there. |
| Get the videos of an old project | Clone its repository from the old folder, for example `/data/repositories-054/`, with git. It is a normal bare repository. |

## Restore an archived project

An archived project is hidden and [takes no new work](../adr/83-an-archive-hides-a-project.md), and its git repository and its files stay. An organization admin sees it: choose **Archived** on the page **Projects**. To open it for all persons again, remove the archive from its row of the database. `aula-cloud-054` is the name of the database in your config, `<org>` is the address of the organization, and `<address>` is an address of the project:

```bash
docker exec postgres psql --username aula --dbname aula-cloud-054 --command \
  "UPDATE projects SET archived_by = NULL, archived_at = NULL WHERE id = (SELECT project FROM project_addresses JOIN org_addresses USING (org) WHERE org_addresses.address = '<org>' AND project_addresses.address = '<address>')"
```

## Update to a new version

Update the install first, then the projects: an install does not have the files of a version that is newer than it.

1. Make [a backup](#make-a-backup) of the database and of the volume `data`.
2. Read the notes of [the release](https://github.com/lucasavila00/aula/releases). An update keeps the data. Until aula v1, a release with a big change can need [a start with no data](#start-with-no-data): its notes say it.
3. Compare your two config files with [`aula-cloud-bff.jsonc`](../../crates/aula-cloud-bff/example/aula-cloud-bff.jsonc) and [`aula-cloud-git-build.jsonc`](../../crates/aula-cloud-git-build/example/aula-cloud-git-build.jsonc) of the release. A server does not start with a value that is missing or that it does not know.
4. Stop and remove the two containers. Then start the new version with the commands of [the install](#install-it), and the same volumes:

   ```bash
   docker stop aula-cloud-bff aula-cloud-git-build
   docker rm aula-cloud-bff aula-cloud-git-build
   ```

To go back to the old version, put back the backup: the new version changed the tables of the database, and the old version does not start with them. If you started the new version with new names, [write the old names](#start-with-no-data) again: you need no backup.

With Docker, the app does not answer during the change. A build that runs gets the state `stopped`, and its next build starts by itself in the new version.
