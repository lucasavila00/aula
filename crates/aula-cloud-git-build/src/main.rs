//! The program `aula-cloud-git-build`: the library has what it does.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use aula_cloud_git_build::settings::Settings;
use aula_cloud_git_build::{GitBuild, serve};
use aula_cloud_store::Failure;
use aula_diagnostic::causes;
use tokio::net::TcpListener;

const PORT: u16 = 8080;

fn main() -> ExitCode {
    if let Some(code) = aula_git_server::pre_receive() {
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

#[tokio::main]
async fn run() -> Result<(), Failure> {
    let path = env::args_os().nth(1).ok_or("usage: aula-cloud-git-build <settings file>")?;
    let settings = Settings::read(&PathBuf::from(path), |name| env::var(name).ok())?;
    // The image has the version next to the program.
    let program = env::current_exe()?;
    let version = fs::read_to_string(program.with_file_name("version"))?;
    let server = GitBuild::open(settings, version.trim().to_owned()).await?;
    server.follow_git().await?;
    let listener = TcpListener::bind(("0.0.0.0", PORT)).await?;
    println!("aula-cloud-git-build is ready on the port {PORT}");
    serve(&server, listener).await
}
