//! The server of aula-cloud: one program with the web app, the sign-in, the OAuth server of the MCP
//! clients, MCP, git, the database and the files. `docs/adr/46-cloud-server.md` has its design.
//!
//! The web app is `packages/aula-cloud-client`. The player is in the package `@beff/aula-cli` of the
//! version that a repository pins.
//!
//! # Run it
//!
//! `aula-cloud-server <settings file>`, with the secret of the client at the issuer in
//! `OIDC_CLIENT_SECRET`, the password of the database in `DATABASE_PASSWORD`, the access key of the bucket in
//! `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, and the email of the person who is
//! always an admin in `FORCED_ADMIN_EMAIL`. Its database is Postgres 18, and its bucket is
//! one of any S3 server.
//! It listens on the port 8787. It ships only as a Docker image:
//!
//! ```sh
//! pnpm build:cloud-image
//! docker run -p 8787:8787 -e OIDC_CLIENT_SECRET -e DATABASE_PASSWORD -e AWS_ACCESS_KEY_ID \
//!   -e AWS_SECRET_ACCESS_KEY -e FORCED_ADMIN_EMAIL \
//!   -v ./aula-cloud.jsonc:/etc/aula-cloud/aula-cloud.jsonc:ro \
//!   -v aula-cloud-data:/data -v aula-cloud-builds:/builds aula-cloud
//! ```
//!
//! A release publishes the image: [the install page](../../docs/cloud/install.md) is for the person who
//! runs it.
//!
//! `example/aula-cloud.jsonc` has each setting. aula-cloud supports only English for now: the server does
//! not start with another `language`. The two origins, `app` and `media`, go to the same
//! port: the server tells them apart by the `Host` header, so a proxy in front of it must keep that
//! header.
//!
//! # The two volumes
//!
//! `data` has what nobody can make again: back it up. `builds` has what a build can make again: it
//! needs no backup. The database is in Postgres: back it up with `data`. The files that the viewers load are in the
//! S3 bucket (`src/bucket.rs`): a build can make them again too. `database` and
//! `repositoriesFolderName` are settings: with new names and an empty `builds`, the server starts with no data, and the
//! old data stays.
//!
//! | Volume | Path | What it is |
//! | --- | --- | --- |
//! | `data` | `<repositoriesFolderName>/<id>.git` | The git repository of each project. |
//! | `data` | `aula-cloud.lock` | An empty file. The server that runs has its lock: a second one does not start. |
//! | `builds` | `files/<key>` | The result and the log of each build, and the speech. The keys are those of `docs/contracts/stored-data.md`. |
//! | `builds` | `programs/aula-<version>` | The aula program of each version that a repository pins. |
//! | `builds` | `tmp/` | The files that are being written, and the work folder of each build. |
//!
//! # The builds
//!
//! `src/builds.rs` makes the row of a build, `src/queue.rs` runs the rows, `src/making.rs` makes one build,
//! `src/sites.rs` puts its files in the bucket and writes its rows, and `src/media.rs` serves it. The
//! server that speaks the voices of Phonon is another program: `speech` of the settings has its URL.
//!
//! # A new page
//!
//! 1. Add a row to the table of the routes, `crates/aula-cloud-contract/src/routes.rs`: the path with its types, and who
//!    can ask.
//! 2. Add its handler in `src/routes.rs`. The handler gets the person who asks from the guard.
//! 3. Run `pnpm install`: the web app gets the types.
//! 4. Add an example of its parameters in `src/pages/tests/routes.rs`.
//!
//! # What a person does
//!
//! `src/projects.rs` has the projects and their addresses. `src/records.rs` has the rows of their drafts and versions,
//! and `src/project_git.rs` each other read of git. `src/pages/actions.rs` has the actions of the web app: a project, a draft, Publish and Retry. Publish
//! makes no build: the new commit of `main` has the files of the draft, so it takes the build of the draft.
//!
//! `src/people.rs` has the persons who signed in, and `src/levels.rs` what the level of a person lets them do.
//!
//! `src/strangers.rs` says what a request with no sign-in can read: the home page, one published video of a public
//! project, with its key, and the pages of a listed project. `src/embed.rs` is the player of such a video in a page of
//! another site.
//!
//! `src/comments.rs` has the comments on the videos, and the list of the comments that a draft fixes.
//!
//! `src/threads.rs` has the threads of a draft: what a person writes about it before the publish. An open
//! thread stops the publish. A message and a publish take the same lock, so a thread is never lost.
//!
//! `src/undo.rs` lets an agent archive a comment or a thread that it wrote, and nothing of a person.
//!
//! `src/mcp.rs` has the tools of the agent, and `src/card.rs` the cards that the tool `show` puts in a
//! chat. `src/limits.rs` counts the calls of the tools.
//!
//! # Change a query or a table
//!
//! `migrations/0001_tables.sql` has the tables: `docs/adr/46-cloud-server.md`, "The migrations", says how to
//! change it. The build checks each query with the data in `.sqlx/`. After a change of a query or of the
//! tables, write the data again, with `sqlx-cli` 0.9:
//!
//! ```sh
//! docker compose up --detach --wait postgres s3
//! export DATABASE_URL=postgres://aula:the-password-of-the-tests@127.0.0.1:5432/aula-cloud-queries
//! cargo sqlx database reset -y
//! cargo sqlx prepare
//! ```
//!
//! # Tests
//!
//! The tests use the Postgres and the S3 server of `compose.yaml`: run `docker compose up --detach --wait postgres s3`
//! first. Each test has a database (`src/database/tests.rs`) and a bucket (`src/bucket/tests.rs`) of its own.
//!
//! `src/pages/tests.rs` sends the requests of the web app to a project with a version and a draft.
//!
//! `src/builds/tests.rs` builds a repository from the push to the player, publishes it, and reads its cards
//! over MCP. It starts `target/aula`: run `pnpm build:aula` first, then `pnpm test rust`.
//!
//! The browser tests run the image with the speech server
//! [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en): the Playwright project
//! `cloud-chromium` (`packages/web-tests`).

mod activity;
mod answer;
mod artifacts;
mod bucket;
mod builds;
mod card;
mod cdn;
mod comments;
mod database;
mod embed;
mod files;
mod git;
mod grants;
mod issuer;
mod levels;
mod limits;
mod log;
mod making;
mod mcp;
mod media;
mod oauth;
mod pages;
mod paging;
mod people;
mod players;
mod project_git;
mod projects;
mod queue;
mod records;
mod routes;
mod sealed;
mod server;
mod session;
mod settings;
mod sign_in;
mod sites;
mod speech;
mod starts;
mod steps;
mod stored;
mod strangers;
mod threads;
mod undo;
mod web_app;

use std::env;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};

use crate::answer::Failure;
use crate::server::{Server, router};
use crate::settings::Settings;
use crate::web_app::WebApp;

const PORT: u16 = 8787;

fn main() -> ExitCode {
    if let Some(code) = aula_git_server::pre_receive() {
        return code;
    }
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("aula-cloud-server: {error}");
            ExitCode::FAILURE
        }
    }
}

#[tokio::main]
async fn run() -> Result<(), Failure> {
    let path = env::args_os().nth(1).ok_or("usage: aula-cloud-server <settings file>")?;
    let settings = Settings::read(&PathBuf::from(path), |name| env::var(name).ok())?;
    // The image has the web app next to the program.
    let program = env::current_exe()?;
    let web_app = WebApp::read(program.parent().ok_or("the program has no folder")?)?;
    let server = Server::open(settings, web_app).await?;
    server.follow_git().await?;
    let listener = TcpListener::bind(("0.0.0.0", PORT)).await?;
    println!("aula-cloud is ready at {}", server.settings.app.url);
    serve(&server, listener).await
}

/// Runs `server` until a signal stops it. Then the queue ends its builds, and at the same time the requests that run get
/// their answers. The next signals change nothing.
pub async fn serve(server: &Arc<Server>, listener: TcpListener) -> Result<(), Failure> {
    let mut stop = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let app = router(server)?;
    let queue = queue::start(server);
    let stopped = server.clone();
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            tokio::select! { _ = stop.recv() => {}, _ = interrupt.recv() => {} }
            stopped.stopping.send_replace(true);
        })
        .await?;
    queue.await?;
    server.database.close().await;
    Ok(())
}
