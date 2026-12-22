//! The server of aula-cloud outside Cloudflare: one program with the web app, the sign-in, the
//! database and the files. `docs/adr/46-cloud-server.md` has its design.
//!
//! It runs next to the Cloudflare Worker (`packages/aula-cloud-worker`) until it does the same. The
//! web app, the player and the browser tests are the spec: this server gives them the status, the
//! headers and the body that the Worker gives.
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
//! `example/aula-cloud.jsonc` has each setting. The two origins, `app` and `media`, go to the same
//! port: the server tells them apart by the `Host` header, so a proxy in front of it must keep that
//! header.
//!
//! # The two volumes
//!
//! `data` has what nobody can make again: back it up. `builds` has what a build can make again: it
//! needs no backup.
//!
//! | Volume | Path | What it is |
//! | --- | --- | --- |
//! | `data` | `aula-cloud.sqlite` | The database. |
//! | `builds` | `files/<key>` | The files that never change. The keys are those of `docs/contracts/stored-data.md`. |
//! | `builds` | `tmp/` | The files that are being written. |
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
//! The browser tests run the image: the Playwright project `cloud-server-chromium`
//! (`packages/web-tests`). `cloud.spec.ts` is one spec for the Worker and for this server. It stops
//! after the step `LAST_STEP` of `cloud-setup.ts` here.

mod answer;
mod builds;
mod cdn;
mod database;
mod files;
mod grants;
mod issuer;
mod making;
mod media;
mod players;
mod results;
mod server;
mod session;
mod settings;
mod sites;
mod speech;
mod web_app;

use std::env;
use std::path::PathBuf;
use std::process::ExitCode;

use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};

use crate::answer::Failure;
use crate::server::{Server, router};
use crate::settings::Settings;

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
    let server = Server::open(settings, env::current_exe()?.with_file_name("app")).await?;
    let mut stop = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let listener = TcpListener::bind(("0.0.0.0", PORT)).await?;
    println!("aula-cloud is ready at {}", server.settings.app.url);
    axum::serve(listener, router(server.clone()))
        // The requests that run get their answers.
        .with_graceful_shutdown(async move {
            tokio::select! { _ = stop.recv() => {}, _ = interrupt.recv() => {} }
        })
        .await?;
    server.database.close().await;
    Ok(())
}
