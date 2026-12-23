//! The server of aula-cloud: one program with the web app, the sign-in, the OAuth server of the MCP
//! clients, MCP, git, the database and the files. `docs/adr/46-cloud-server.md` has its design.
//!
//! The web app is `packages/aula-cloud-client`. The player is in the package `@beff/aula-cli` of the
//! version that a repository pins.
//!
//! # Run it
//!
//! `aula-cloud-server <settings file>`, with the secret of the client at the issuer in
//! `OIDC_CLIENT_SECRET`. It listens on the port 8787. It ships only as a Docker image:
//!
//! ```sh
//! pnpm build:cloud-image
//! docker run -p 8787:8787 -e OIDC_CLIENT_SECRET \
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
//! # Try it on one computer
//!
//! `compose.yaml` starts the server, Keycloak and the speech server. You need Linux x64, Docker with Compose
//! 2.23.1 or later, and a checkout of this repository. It is only for tests: its passwords are public.
//!
//! ```sh
//! docker compose up
//! ```
//!
//! The stack is ready when the log says `aula-cloud is ready at http://localhost:8787`. Open this URL, and
//! sign in with the name `alice` and the password `alice`. To connect Claude Code:
//!
//! ```sh
//! claude mcp add --transport http aula-cloud http://localhost:8787/mcp
//! ```
//!
//! To use the server of your checkout, build its image and give its name:
//!
//! ```sh
//! pnpm build:cloud-image
//! AULA_CLOUD_IMAGE=aula-cloud docker compose up
//! ```
//!
//! To remove the containers and all the data:
//!
//! ```sh
//! docker compose down --volumes
//! ```
//!
//! # The two volumes
//!
//! `data` has what nobody can make again: back it up. `builds` has what a build can make again: it
//! needs no backup.
//!
//! | Volume | Path | What it is |
//! | --- | --- | --- |
//! | `data` | `aula-cloud.sqlite` | The database. |
//! | `data` | `repositories/<project>.git` | The git repository of each project. |
//! | `builds` | `files/<key>` | The files that never change. The keys are those of `docs/contracts/stored-data.md`. |
//! | `builds` | `programs/aula-<version>` | The aula program of each version that a repository pins. |
//! | `builds` | `tmp/` | The files that are being written, and the work folder of each build. |
//!
//! # The builds
//!
//! `src/builds.rs` is the queue, `src/making.rs` makes one build, and `src/media.rs` serves it. The
//! server that speaks the cloud voices is another program: `speech` of the settings has its URL.
//!
//! # What a person does
//!
//! `src/pages/actions.rs` has the actions of the web app: a project, a draft, Publish and Retry. Publish
//! makes no build: the new commit of `main` has the files of the draft, so it takes the build of the draft.
//!
//! `src/mcp.rs` has the tools of the agent, and `src/card.rs` the cards that the tool `show` puts in a
//! chat. `src/limits.rs` counts the calls of the tools.
//!
//! # Change a query or a table
//!
//! The build checks each query with the data in `.sqlx/`. A change of the tables is a new file in
//! `migrations/`. After a change of a query or of the tables, write the data again, with `sqlx-cli`
//! 0.9:
//!
//! ```sh
//! export DATABASE_URL=sqlite:/tmp/aula-cloud.sqlite
//! cargo sqlx database setup
//! cargo sqlx prepare
//! ```
//!
//! # Tests
//!
//! `src/pages/tests.rs` sends the requests of the web app to a project with a version and a draft.
//!
//! `src/builds/tests.rs` builds a repository from the push to the player, publishes it, and reads its cards
//! over MCP. It starts `target/aula`: run `pnpm build:aula` first, then `pnpm test cloud-build`.
//!
//! The browser tests run the image with the speech server
//! [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en): the Playwright project
//! `cloud-chromium` (`packages/web-tests`).

mod answer;
mod artifacts;
mod builds;
mod card;
mod cdn;
mod database;
mod files;
mod git;
mod grants;
mod issuer;
mod limits;
mod making;
mod mcp;
mod media;
mod oauth;
mod pages;
mod players;
mod records;
mod server;
mod session;
mod settings;
mod sites;
mod speech;
mod steps;
mod stored;
mod web_app;

use std::env;
use std::path::PathBuf;
use std::process::ExitCode;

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
    let settings = Settings::read(&PathBuf::from(path))?;
    // The image has the web app next to the program.
    let program = env::current_exe()?;
    let web_app = WebApp::read(program.parent().ok_or("the program has no folder")?)?;
    let server = Server::open(settings, web_app).await?;
    server.take_lost_pushes().await?;
    let app = router(&server)?;
    let mut stop = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let listener = TcpListener::bind(("0.0.0.0", PORT)).await?;
    println!("aula-cloud is ready at {}", server.settings.app.url);
    axum::serve(listener, app)
        // The requests that run get their answers.
        .with_graceful_shutdown(async move {
            tokio::select! { _ = stop.recv() => {}, _ = interrupt.recv() => {} }
        })
        .await?;
    server.database.close().await;
    Ok(())
}
