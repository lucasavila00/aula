//! The frontend server of aula-cloud: the web app, the sign-in, the OAuth server of the MCP clients, MCP, the videos and
//! the issues. `docs/adr/46-cloud-server.md` has its design.
//!
//! It is a separate crate from the git + build server (`crates/aula-cloud-git-build`) because an install can have more
//! than one copy of this one: it has no volume, and all that the copies share is in Postgres and in the bucket. The
//! two servers share the tables and the rows of `crates/aula-cloud-store`. `src/git_build.rs` sends the calls to the
//! other server, and `src/git.rs` sends each clone and push there as a stream. The browser, git and the agent reach only
//! this server. When the other one does not answer, what needs only Postgres and the bucket goes on.
//!
//! The web app is `packages/aula-cloud-client`. The player is in the package `@beff/aula-cli` of the
//! version that a project pins.
//!
//! # Run it
//!
//! `aula-cloud-bff <config file>`, with the secret of the client at the issuer in
//! `OIDC_CLIENT_SECRET`, the secret of the install in `TOKEN_SIGNING_SECRET` (32 characters or more: make it with
//! `openssl rand -base64 32`), the password of the database in `DATABASE_PASSWORD`, and the access key of the bucket in
//! `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Its database is Postgres 18, and its bucket is
//! one of any S3 server.
//! The keys of the sign-ins, the MCP clients, the cards, the narration URLs and the links of the MP4 files come from
//! `TOKEN_SIGNING_SECRET`: [the install page](../../docs/cloud/install.md#the-config-files) says what a change of it does.
//! It listens on the port 8787. It ships only as a Docker image: `pnpm build:cloud-images`.
//!
//! A release publishes the images: [the install page](../../docs/cloud/install.md) is for the person who
//! runs them.
//!
//! `example/aula-cloud-bff.jsonc` has each value. aula-cloud supports only English for now: the server does
//! not start with another `videoLanguage`. `appUrl` is the one origin of the install: the web app, the videos,
//! MCP and git. A proxy in front of the server must keep the `Host` header.
//!
//! # The builds and the downloads
//!
//! `docs/adr/78-a-run-makes-a-build-or-a-download.md` has the words. `src/runs.rs` finds the run that a person or an agent
//! names by its number, when they can read its project. `aula_cloud_store::runs` stops it and moves it, and
//! `aula_cloud_store::tasks` retries its build or its download. Each one is only a row, and the queue of the other server
//! reads the rows. `src/media.rs` serves the files of the builds from the bucket.
//!
//! # A new page
//!
//! 1. Add a row to the table of the routes, `crates/aula-cloud-contract/src/routes.rs`, in the scope that has
//!    who can ask.
//! 2. Add its handler in `src/routes.rs`. The handler gets the person who asks from the guard.
//! 3. Run `pnpm install`: the web app gets the types.
//! 4. Add an example of its parameters in `src/pages/tests/routes.rs`.
//!
//! # What a person does
//!
//! `src/projects.rs` has the projects and their addresses. `src/pages/actions.rs` has the actions of the web app: a
//! project, a draft, Publish, Retry and Stop. Publish makes no build: the new commit of `main` has the files of
//! the head of the draft, so its build is the build of that head.
//!
//! `src/sign_in.rs` says who has a sign-in, and `src/orgs.rs` in which organizations this person is. Only the guard in
//! `src/routes.rs` and the MCP tools ask the two: `docs/adr/77-organizations-own-the-projects.md`.
//!
//! `src/people.rs` has the members of an organization, and `src/roles.rs` what the role of a person lets them do.
//!
//! `src/narrator.rs` has the narration URLs: a member makes one with their agent, and aula speaks with it.
//! `src/speech_calls.rs` reads the sentences and their cost for the page Narration.
//!
//! `src/strangers.rs` says what a request with no sign-in can read: the home page, one published video of a public
//! project, with its link id, and the pages of a listed project. `src/embed.rs` is the player of such a video in a page of
//! another site.
//!
//! `src/issues.rs` has the issues on the videos, and the list of the issues that a draft fixes.
//!
//! `src/snapshot_diff.rs` compares a video of two builds: the chapters and the words of the narration that changed.
//!
//! `src/comments.rs` has the comments on a draft: what a person writes about it before the publish. An open
//! comment stops the publish. A comment and a publish lock the row of the project, so a comment is never lost.
//!
//! `src/undo.rs` lets an agent archive an issue or a comment that it wrote, and nothing of a person.
//!
//! `src/mcp.rs` has the tools of the agent, and `src/card.rs` the cards that the tool `show` puts in a
//! chat. `src/limits.rs` counts the calls of the tools, and the sentences of the narration URLs.
//!
//! # Tests
//!
//! The tests use the Postgres and the S3 server of `compose.yaml`: run `docker compose up --detach --wait postgres s3`
//! first. Each test has a database and a bucket of its own (`crates/aula-cloud-store/tests/support/mod.rs`).
//!
//! `src/pages/tests.rs` sends the requests of the web app to a project with a version and a draft.
//!
//! Each test starts the git + build server too, and reaches it over HTTP.
//!
//! `src/builds/tests.rs` builds a project from the push to the player, publishes it, and reads its cards
//! over MCP. It starts `target/aula`: run `pnpm build:aula` first, then `pnpm test rust-cloud`.
//!
//! The browser tests run the two images with the speech server
//! [`kokoro-native-en`](https://github.com/lucasavila00/kokoro-native-en): the Playwright project
//! `cloud-chromium` (`packages/web-tests`).

mod activity;
mod answer;
mod builds;
mod card;
mod cdn;
mod comments;
mod config;
mod downloads;
mod embed;
mod git;
mod git_build;
mod grants;
mod install_admin_panel;
mod issuer;
mod issues;
mod limits;
mod log;
mod mcp;
mod media;
mod memory;
mod narrator;
mod oauth;
mod orgs;
mod pages;
mod paging;
mod people;
mod players;
mod projects;
mod records;
mod revisions;
mod roles;
mod routes;
mod runs;
mod sealed;
mod search;
mod server;
mod session;
mod sign_in;
mod sites;
mod snapshot_diff;
mod speech_calls;
mod strangers;
mod undo;
mod web_app;

#[cfg(test)]
#[path = "../../aula-cloud-store/tests/support/mod.rs"]
mod stores;

use std::env;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use aula_cloud_store::settings::EVERY;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};

use crate::answer::Failure;
use crate::config::Config;
use crate::server::{Server, router};
use crate::web_app::WebApp;

const PORT: u16 = 8787;

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("aula-cloud-bff: {error}");
            ExitCode::FAILURE
        }
    }
}

#[tokio::main]
async fn run() -> Result<(), Failure> {
    let path = env::args_os().nth(1).ok_or("usage: aula-cloud-bff <config file>")?;
    let config = Config::read(&PathBuf::from(path), |name| env::var(name).ok())?;
    // The image has the web app next to the program.
    let program = env::current_exe()?;
    let web_app = WebApp::read(program.parent().ok_or("the program has no folder")?)?;
    let server = Server::open(config, web_app).await?;
    let listener = TcpListener::bind(("0.0.0.0", PORT)).await?;
    println!("aula-cloud is ready at {}", server.config.app_url.url);
    serve(&server, listener).await
}

/// Runs `server` until a signal stops it. Then the requests that run get their answers. The next signals change nothing.
pub async fn serve(server: &Arc<Server>, listener: TcpListener) -> Result<(), Failure> {
    let mut stop = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let app = router(server);
    let store = &server.store;
    let settings = store.settings.follow(&store.database, EVERY, server.stopping.subscribe());
    let stopped = server.clone();
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            tokio::select! { _ = stop.recv() => {}, _ = interrupt.recv() => {} }
            stopped.stopping.send_replace(true);
        })
        .await?;
    settings.await?;
    server.store.database.close().await;
    Ok(())
}
