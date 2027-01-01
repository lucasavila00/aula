# Install aula-cloud on one VM

This page is for a person who wants aula-cloud for themselves and some friends. One Compose file has all of it: the app, the sign-in with an email and a password, the certificates and a backup each night. You add only your config and your secrets.

For an install in a company, with your own proxy, Postgres, bucket or sign-in, refer to [Install aula-cloud with Docker](install.md). That page also says what each value is.

## What you need

| Part | What it must be |
| --- | --- |
| A VM | Linux x64 with 4 cores, 8 GB of memory and 80 GB of disk. The images are not for Arm. It needs [Docker](https://docs.docker.com/engine/install/) with Compose, git and cron. |
| Two host names | One for the app, for example `videos.example.com`, and `auth.` before it for the sign-in: `auth.videos.example.com`. |
| Open ports | 80 and 443, from the internet. |
| A mail account | It sends the links to choose a password. Each account that has SMTP on port 587 is good. |
| A bucket at another company | An S3 bucket for the backup, for example Cloudflare R2. |

Some companies block port 587 of a new VM. Ask them to open it.

## Install it

### 1. The host names

At your DNS provider, make an `A` record for each of the two names, with the IP address of the VM. The install gets its certificates when it starts, so the names must work before.

### 2. The folder

On the VM, get the folder of [a release](https://github.com/lucasavila00/aula/releases). Write its version without the `v`:

```bash
mkdir aula-cloud && cd aula-cloud
curl -L https://github.com/lucasavila00/aula/archive/refs/tags/v<version>.tar.gz |
  tar -xz --strip-components=3 --wildcards '*/deploy/one-vm/*'
cp .env.example .env
```

Keep the folder in a private git repository of your own. Git ignores `.env`, which has the secrets.

You change only three files: `aula-cloud-bff.jsonc`, `aula-cloud-git-build.jsonc` and `.env`.

### 3. The config

In `aula-cloud-bff.jsonc`, write:

1. Your host name, in `appUrl` and in `oidcIssuerUrl`.
2. Your email, in `installAdmins`. Use it to sign in: you are then an install admin.

The other values, and those of `aula-cloud-git-build.jsonc`, are good for this VM.

### 4. The secrets

Write each value of `.env`:

| Variable | Its value |
| --- | --- |
| `HOST_NAME` | The host name of the app, for example `videos.example.com` |
| `DATABASE_PASSWORD`, `S3_PASSWORD`, `TOKEN_SIGNING_SECRET`, `OIDC_CLIENT_SECRET`, `KEYCLOAK_ADMIN_PASSWORD` | The output of `openssl rand -hex 32`, a new one for each |
| `SMTP_HOST` | The server of the mail account, for example `smtp.gmail.com` |
| `SMTP_USER` and `SMTP_PASSWORD` | The user and the password of the mail account. For Gmail, the password is an [app password](https://support.google.com/accounts/answer/185833), without its spaces. |
| `SMTP_FROM` | The address that people see. For Gmail, it is the address of the account. |
| `BACKUP_S3_…` | The bucket of [the backup](#5-the-bucket-of-the-backup) |

Keep a copy of `.env` in a password manager. It is not in the backup, and you need it to put a backup back.

### 5. The bucket of the backup

1. Make a private bucket.
2. Give it a lifecycle rule: delete the objects with the prefix `days/` after 14 days. Add no rule for another prefix.
3. Make an access key that can read and write the objects of this bucket, and only this one.
4. Write the bucket and the key in `.env`. For R2, the endpoint is `https://<account id>.r2.cloudflarestorage.com`, and the region is `auto`.

### 6. Start it

```bash
docker compose up --detach
docker compose logs --follow aula-cloud-bff
```

The app is ready when the log says `aula-cloud is ready at` and your URL. When a value of `.env` is missing, nothing starts, and the last line of the error names it. Compose can first print warnings about it.

Now open the page of the sign-in, before you give the URL to a person:

1. Open `https://auth.videos.example.com/admin/`, with your host name.
2. Sign in as `admin`, with the value of `KEYCLOAK_ADMIN_PASSWORD`.
3. Read the code of the page with an app of your phone, for example Google Authenticator, and write the number that the app shows. Each later sign-in as `admin` asks for a number.
4. Write your email and your name.

This page is Keycloak, the program of the sign-in. `admin` is only for this page.

Then [invite yourself](#invite-a-person) with your email, and open the app. In the menu of your profile, select **Install Admin Panel**, turn on **People can make organizations**, and select **Save**. You and each person that you invite can then make an organization.

### 7. The backup each night

`crontab -e` opens the list of the commands that the VM starts by itself. Do this as a person who can run `docker`. Add this line, with the path of your folder:

```text
0 3 * * * systemd-cat --identifier=aula-cloud-backup /home/me/aula-cloud/backup.sh
```

Then [make a backup now](#make-a-backup-now), to see that the bucket works.

## Invite a person

Only the people that you add can sign in.

1. Open `https://auth.videos.example.com/admin/` and sign in as `admin`.
2. Select **Manage realms**, then **aula**, then **Users**.
3. Select **Create new user**, or **Add user** when the list has a person. Write only the email, and select **Create**.
4. On the tab **Credentials**, select **Credential Reset**.
5. In **Reset action**, select **Update Password**. Then select **Send Email**.

The person gets an email with a link that works for 12 hours. They choose a password and write their name. If the link is too old, send another one.

Then the person:

1. Opens `https://videos.example.com` and signs in.
2. Makes an organization. Or you [add them to yours](install.md#add-remove-and-leave), after they signed in. The projects of an organization are only for its members.
3. In claude.ai, opens **Settings**, then **Connectors**, adds a custom connector with the URL `https://videos.example.com/mcp`, and signs in.
4. Asks Claude to make a video.

A person who loses their password selects **Forgot Password?** on the page of the sign-in.

To remove a person, set **Enabled** to off on their page in **Users**. They lose the access in one hour at most.

## Other changes

| To do this | Do this |
| --- | --- |
| Use one organization for all, as a team does | Make your organization. In **Install Admin Panel**, turn off **People can make organizations** and turn on **Organizations can add everyone who signs in**. Then choose a role in **Everyone who signs in joins**, on the page **Settings** of your organization. |
| Change the limits of a person | Open **Install Admin Panel**: refer to [the settings](install.md#the-settings). |
| Use aula-cloud in a team of Claude | The owner of the team adds the connector one time, and you change **Ways to connect** in **Install Admin Panel**: refer to [A team of Claude](install.md#a-team-of-claude). |
| Have more voices than those of aula | Add [a speech server](install.md#the-speech-server), and its name and URL to `speechServers` in `aula-cloud-git-build.jsonc`. |
| Use another mail account | Change it in Keycloak: **Realm settings**, then **Email**. Keycloak reads the mail account of `.env` only at its first start. |
| Change `KEYCLOAK_ADMIN_PASSWORD` | Change the password in Keycloak, in the menu of the `admin`. It also comes from `.env` only at the first start. |

After a change of `aula-cloud-bff.jsonc`, run `docker compose restart aula-cloud-bff`. After a change of `aula-cloud-git-build.jsonc`, run `docker compose restart aula-cloud-git-build`.

## The memory

The config lets two runs work at the same time, with 2 GiB for each. The other 4 GiB are for the servers and the system. This is what the test of this page measured, with the files that Linux keeps in memory:

| The server | Its most memory |
| --- | --- |
| Keycloak | 1 GiB, which is its limit in `compose.yaml`. The program itself uses 0.7 GiB. |
| Postgres | 0.2 GiB |
| Caddy, the S3 server and the frontend server together | 0.1 GiB |
| The git + build server at rest | Less than 0.1 GiB |
| The git + build server in a build of one short video | 0.7 GiB |

A large project uses more. When a build stops because of the memory, its error names `limits.maxMemoryGigabytes`. [The memory of the server](install.md#the-memory-of-the-server) says how to choose the two values.

## Make a backup now

```bash
./backup.sh
```

The app stops for some seconds. The last line says the date of the backup, for example `2026-12-31-0300`, in UTC.

| In the bucket | What it is |
| --- | --- |
| `days/<date>.tar.gz` | The databases of aula-cloud and of Keycloak, and the git repositories, all of the same moment |
| `files/` | The files of the videos. A file never changes, so each one goes to the bucket one time. |

The MP4 files that people download are not in the backup. The script deletes those that are older than `downloadDays` of `aula-cloud-git-build.jsonc`.

When a step fails, the servers of the app start again, and the script ends with an error. To see what the backup of each night said:

```bash
journalctl --identifier=aula-cloud-backup
```

## Put a backup back

Do this on an empty VM.

1. Do the steps [1](#1-the-host-names) and [2](#2-the-folder), but take the folder from your own git repository, and `.env` from your password manager.
2. See which backups there are:

   ```bash
   docker compose run --rm rclone 'rclone lsf backup:$BACKUP_S3_BUCKET/days'
   ```

3. Put one back. This starts the app too:

   ```bash
   ./restore.sh <date>
   ```

4. Add [the line of the night](#7-the-backup-each-night).

The people keep their passwords, and each link of a video works. `restore.sh` does nothing on a VM that has the data of an install.

## Update to a new version

1. [Make a backup](#make-a-backup-now).
2. Read the notes of [the release](https://github.com/lucasavila00/aula/releases). An update keeps the data. Until aula v1, a release with a big change can need [a start with no data](install.md#start-with-no-data): its notes say it.
3. Get the files of the new version. This replaces all of them but your three:

   ```bash
   curl -L https://github.com/lucasavila00/aula/archive/refs/tags/v<version>.tar.gz |
     tar -xz --strip-components=3 --wildcards --exclude='aula-cloud-*.jsonc' '*/deploy/one-vm/*'
   ```

4. Compare your two config files and your `.env` with those of the release. A new version can have a new value, and does not start without it.
5. Stop the old servers, start the new ones, and delete the old images. The app does not answer for a few minutes:

   ```bash
   docker compose down
   docker compose up --detach
   docker image prune --all
   ```

## What is not tested

A test of aula installs all of this page on one computer, with a local certificate, a test mail server and an S3 server for the backup. It invites a person, publishes a video, makes a backup and puts it back. No test uses claude.ai, a certificate of the internet, a real mail account or Cloudflare R2.
