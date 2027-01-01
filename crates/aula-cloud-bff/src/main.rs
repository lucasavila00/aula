//! # What it is
//!
//! The frontend server of aula-cloud: the one web server that browsers, git clients and agents reach. It has the pages of the web
//! app, the sign-in, the OAuth server of the MCP clients, the MCP server, the videos, the issues and the comments.
//! `docs/adr/46-cloud-server.md` has its design.
//!
//! It knows all the words of aula-cloud. An install can have more than one copy of it: it has no volume, and all that the copies share is
//! in Postgres and in the bucket.
//!
//! # What it refuses
//!
//! - **What needs a disk or a long time:** a repository, a build, the sound of a sentence. The answer to a clone looks right here, because
//!   the git client asks this server. But `src/git.rs` only checks the token, and the other server answers.
//! - **What the two servers must do in the same way.** A decision on plain values is in `aula-cloud-rules`, and a row that both
//!   read is in `aula-cloud-store`.
//! - **A path that is not in the table of the routes.** The table says who can ask for each one.
//!
//! # What it exports
//!
//! No crate imports it. Its API is its HTTP paths, on the port 8787. `crates/aula-cloud-contract/src/routes.rs` has all of them, with who can ask:
//!
//! | Path | Who calls it |
//! | --- | --- |
//! | `/`, `/<org>/…`: the pages and the actions | The web app `aula-cloud-client`, in the browser of a person |
//! | `/<org>/v/<link id>`, `/<org>/embed/<link id>` | Anyone with the link of a video of a public project. The second one is for a page of another site |
//! | `/<org>/s/…`, `/<org>/card/…` | The player of a video, in the web app and in the card of a chat |
//! | `/mcp` | The agent of a person. `src/mcp.rs` has its tools |
//! | `/register`, `/authorize`, `/token`, `/.well-known/…` | An MCP client, for its sign-in |
//! | `/login`, `/callback` | The browser, before and after the sign-in at the issuer |
//! | `/<org>/git/<address>.git/…` | A git client |
//! | `/<org>/speech/<token>/…` | The `aula` program on the computer of a member: a narration URL |
//! | `/<org>/download/<token>` | A person, with the link of an MP4 file that an agent gave |
//! | `/app/…`, `/aula-npm/…`, `/aula-cdn/…` | A browser, for the files of the web app, of a player and of the CDN of aula. A build and the sites of `aula build` read the last one too |
//! | `/health` | The probe of the operator: it says if the database answers |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Keep the repositories, make the builds and the MP4 files, and speak | `aula-cloud-git-build`. `src/git_build.rs` sends the calls to it. When it does not answer, what needs only Postgres and the bucket goes on |
//! | Declare the paths, the rights and the data of the pages | `aula-cloud-contract` |
//! | Draw a page | `aula-cloud-client` |
//! | Say which role has a right, and when a draft can be published | `aula-cloud-rules` |
//! | The tables, the queue and the files of the bucket | `aula-cloud-store` |
//! | The player of a video | The version of aula that the project pins. The other server puts it in the bucket |
//! | Know who a person is | The issuer of the install: this server only asks it |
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
//! `src/projects.rs` has the projects and their addresses. `src/pages/actions.rs` has the actions of the web app on
//! a project, a draft, an issue, a comment and a run. Publish makes no build: the new commit of `main` has the files of
//! the head of the draft, so its build is the build of that head.
//!
//! `src/sign_in.rs` says who has a sign-in, and `src/orgs.rs` in which organizations this person is. The guard in
//! `src/routes.rs` asks the two for a page and an action. A path with a credential of its own, for example `/mcp`, git or a
//! narration URL, asks them in its handler: `docs/adr/77-organizations-own-the-projects.md`.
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
//! chat. `src/limits.rs` has the limits of a person: the calls of the tools, the tokens for git, the builds, and the
//! sentences with their cost.
//!
//! # Tests
//!
//! The tests use the Postgres and the S3 server of `compose.yaml`: run `docker compose up --detach --wait postgres s3`
//! first. Each test has a database and a bucket of its own (`test_support` of `aula-cloud-store`).
//!
//! `src/pages/tests.rs` sends the requests of the web app to a project with a version and a draft.
//!
//! These tests, and those of the builds, start the git + build server too, and reach it over HTTP.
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
mod person_settings;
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
