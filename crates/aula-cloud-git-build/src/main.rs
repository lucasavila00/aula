//! The program `aula-cloud-git-build`: the library has what it does.

use std::env;
use std::path::PathBuf;
use std::process::ExitCode;

use aula_cloud_git::CopyUrls;
use aula_cloud_git_build::config::Config;
use aula_cloud_git_build::{GitBuild, serve};
use aula_cloud_store::Failure;
use aula_diagnostic::causes;
use cached_dag::machine;
use tokio::net::TcpListener;
use tokio::runtime::Runtime;

const PORT: u16 = 8080;

fn main() -> ExitCode {
    if let Some(code) = aula_cloud_git::pre_receive() {
        return code;
    }
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("aula-cloud-git-build: {}", causes(&*error));
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), Failure> {
    let runtime = Runtime::new()?;
    let ended = runtime.block_on(start());
    // A step of a build that blocks its thread does not keep the process.
    runtime.shutdown_background();
    ended
}

async fn start() -> Result<(), Failure> {
    let path = env::args_os().nth(1).ok_or("usage: aula-cloud-git-build <config file>")?;
    let config =
        Config::read(&PathBuf::from(path), |name| env::var(name).ok(), machine::most_memory())?;
    let server = GitBuild::open(config, PORT, CopyUrls::of_hosts()).await?;
    // Before a push can come.
    let checked = server.follow_git(None).await?;
    let listener = TcpListener::bind(("0.0.0.0", PORT)).await?;
    println!("aula-cloud-git-build is ready on the port {PORT}");
    serve(&server, checked, listener).await
}
