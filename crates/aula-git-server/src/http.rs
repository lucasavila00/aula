//! Git's smart HTTP: `/git/<address>.git/info/refs`, `git-upload-pack` and `git-receive-pack`.
//! The packs go through in both directions as they come.

use std::collections::HashMap;
use std::future::Future;
use std::io;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, PoisonError};

use async_compression::tokio::bufread::GzipDecoder;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::{Router, routing};
use futures_util::TryStreamExt as _;
use tempfile::{NamedTempFile, TempDir};
use tokio::io::{
    AsyncBufReadExt as _, AsyncRead, AsyncSeekExt as _, AsyncWriteExt as _, BufReader, DuplexStream,
};
use tokio::process::{ChildStdout, Command};
use tokio_util::io::{ReaderStream, StreamReader};

use crate::git::command;
use crate::hook::{EMAIL, HEADS, HOOK, Head, Move, VERDICT, Verdict, heads_text};
use crate::ids::{CommitId, RepositoryId, is_name};
use crate::pkt::{FLUSH, REPORT, TEXT, band, payloads, pkt, read_line};
use crate::repositories::Repositories;

/// The bytes of an answer that wait for a slow client.
const BUFFER: usize = 64 * 1024;
/// What git says of a ref when the hook refuses the push.
const DECLINED: &str = "pre-receive hook declined";

/// What a token can do.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Permission {
    /// Clone and fetch.
    Read,
    /// Clone, fetch and push.
    Write,
}

/// Who asks, and for what.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Access {
    /// The token is good for the repository.
    Granted {
        /// The repository of the address.
        repository: RepositoryId,
        /// The person, as the host names them: `Push::by`.
        person: String,
        /// The email of the person. Each new commit of a push has it as its committer.
        email: String,
        /// What the token can do.
        permission: Permission,
    },
    /// The token is wrong or expired.
    Expired,
    /// The repository is archived.
    Archived,
    /// The address opens no repository.
    Missing,
    /// The host cannot say now who has the token. The text says why.
    Unknown(String),
}

/// An accepted push: a draft moved.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Push {
    /// The repository.
    pub repository: RepositoryId,
    /// The ref that moved, for example `refs/heads/ana-video-1219`.
    pub reference: String,
    /// Its commit before the push. `None` for a new draft.
    pub old: Option<CommitId>,
    /// Its commit now.
    pub new: CommitId,
    /// The person of the token: what `Access::Granted` has.
    pub by: String,
}

/// What the git server asks of the server that uses it.
pub trait Host: Send + Sync + 'static {
    /// The repository at `address`, and who has the token of the request on it. A request with no token
    /// never has access.
    fn access(&self, address: &str, token: Option<&str>) -> impl Future<Output = Access> + Send;

    /// Each commit of the repository that was the newest one of a push, with its draft. A push that
    /// `pushed` got is in it when that call ended.
    fn heads(
        &self,
        repository: &RepositoryId,
    ) -> impl Future<Output = io::Result<Vec<Head>>> + Send;

    /// A push moved a draft. The client gets its answer when this ends. It runs also when the
    /// client is gone. It gives the lines that git shows to who pushed, with `remote:` before each one.
    fn pushed(&self, push: Push) -> impl Future<Output = Vec<String>> + Send;
}

struct Server<H> {
    repositories: Repositories,
    host: H,
    /// Has the hook (a link to this program) and the verdict of each push that runs.
    hooks: TempDir,
    /// The turn of each repository: one push at a time.
    turns: Mutex<HashMap<RepositoryId, Arc<tokio::sync::Mutex<()>>>>,
}

impl<H> Server<H> {
    /// The lock of the pushes of a repository.
    fn turn(&self, repository: &RepositoryId) -> Arc<tokio::sync::Mutex<()>> {
        let mut turns = self.turns.lock().unwrap_or_else(PoisonError::into_inner);
        turns.entry(repository.clone()).or_default().clone()
    }
}

/// The URL of the repository at `address`, on the server at the origin `origin`.
#[must_use]
pub fn remote(origin: &str, address: &str) -> String {
    format!("{origin}/git/{address}.git")
}

/// The routes of `/git/`.
pub fn router<H: Host>(repositories: Repositories, host: H) -> io::Result<Router> {
    let hooks = tempfile::Builder::new().prefix("aula-git-").tempdir()?;
    std::os::unix::fs::symlink(std::env::current_exe()?, hooks.path().join(HOOK))?;
    let server = Arc::new(Server { repositories, host, hooks, turns: Mutex::default() });
    Ok(Router::new().route("/git/{*path}", routing::any(serve::<H>)).with_state(server))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Service {
    UploadPack,
    ReceivePack,
}

impl Service {
    fn name(self) -> &'static str {
        match self {
            Self::UploadPack => "upload-pack",
            Self::ReceivePack => "receive-pack",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Step {
    /// `info/refs`: the refs of the repository.
    Advertisement,
    /// The exchange of the objects.
    Result,
}

/// The service of a request, from its method, its path after `<address>.git/` and its query.
fn service_of(method: &Method, path: &str, query: &str) -> Option<(Service, Step)> {
    let asks = |service: &str| query.split('&').any(|part| part == service);
    match (method, path) {
        (&Method::GET, "info/refs") if asks("service=git-upload-pack") => {
            Some((Service::UploadPack, Step::Advertisement))
        }
        (&Method::GET, "info/refs") if asks("service=git-receive-pack") => {
            Some((Service::ReceivePack, Step::Advertisement))
        }
        (&Method::POST, "git-upload-pack") => Some((Service::UploadPack, Step::Result)),
        (&Method::POST, "git-receive-pack") => Some((Service::ReceivePack, Step::Result)),
        _ => None,
    }
}

async fn serve<H: Host>(State(server): State<Arc<Server<H>>>, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let found =
        parts.uri.path().strip_prefix("/git/").and_then(|path| path.split_once(".git/")).and_then(
            |(address, path)| {
                let service =
                    service_of(&parts.method, path, parts.uri.query().unwrap_or_default())?;
                is_name(address).then_some((address, service))
            },
        );
    let Some((address, (service, step))) = found else {
        return (StatusCode::NOT_FOUND, "not a git URL of aula-cloud").into_response();
    };
    let refuse = |message: &str| {
        let line = pkt(format!("ERR {message}\n").as_bytes());
        answer(service, step, Body::from(line))
    };
    let set_token = format!(
        "git config http.{}/git/.extraHeader \"Authorization: Bearer <the new token>\"",
        server.repositories.origin()
    );
    // A proxy can join two headers with a comma. A token has no comma.
    let authorization: Vec<&str> = parts
        .headers
        .get_all(header::AUTHORIZATION)
        .iter()
        .flat_map(|value| value.to_str().unwrap_or_default().split(','))
        .collect();
    if authorization.len() > 1 {
        return refuse(&format!(
            "this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the address \"{address}\", then run: {set_token} (it replaces the old one), and do not also pass -c"
        ));
    }
    let missing = || {
        let message = format!("there is no repository {address}: call the tool remote");
        (StatusCode::NOT_FOUND, message).into_response()
    };
    let token = authorization.first().and_then(|value| bearer(value));
    let (repository, person, email, permission) = match server.host.access(address, token).await {
        Access::Granted { repository, person, email, permission } => {
            (repository, person, email, permission)
        }
        Access::Expired => {
            return refuse(&format!(
                "the aula-cloud token of this clone expired. Call the tool remote of aula-cloud with the address \"{address}\", then run: {set_token}"
            ));
        }
        Access::Archived => return refuse(&format!("the repository {address} is archived")),
        Access::Missing => return missing(),
        Access::Unknown(why) => return refuse(&why),
    };
    let Some(folder) = server.repositories.find(&repository) else { return missing() };
    if service == Service::ReceivePack && permission == Permission::Read {
        return refuse(&format!("this token can only read the repository {address}"));
    }
    let done = match (step, service) {
        (Step::Advertisement, _) => advertise(service, &folder, &parts.headers).await,
        (Step::Result, Service::UploadPack) => fetch(&folder, &parts.headers, body).await,
        (Step::Result, Service::ReceivePack) => {
            push(server, repository, &folder, (person, &email), &parts.headers, body).await
        }
    };
    match done {
        Ok(body) => answer(service, step, body),
        Err(error) => {
            eprintln!("git {} of {}: {error}", service.name(), folder.display());
            (StatusCode::INTERNAL_SERVER_ERROR, "git failed").into_response()
        }
    }
}

/// The token of `Bearer <token>`.
fn bearer(authorization: &str) -> Option<&str> {
    let (scheme, token) = authorization.trim().split_once(' ')?;
    Some(token.trim()).filter(|token| scheme.eq_ignore_ascii_case("bearer") && !token.is_empty())
}

fn answer(service: Service, step: Step, body: Body) -> Response {
    let step = match step {
        Step::Advertisement => "advertisement",
        Step::Result => "result",
    };
    let kind = format!("application/x-git-{}-{step}", service.name());
    let headers = [(header::CONTENT_TYPE, kind.as_str()), (header::CACHE_CONTROL, "no-cache")];
    (headers, body).into_response()
}

/// The git command of a service, with the version of the protocol that the client asks for.
fn stateless(headers: &HeaderMap) -> Command {
    let mut command = Command::from(command());
    if let Some(version) = protocol(headers) {
        command.env("GIT_PROTOCOL", version);
    }
    command
}

fn protocol(headers: &HeaderMap) -> Option<&str> {
    headers.get("git-protocol")?.to_str().ok()
}

async fn advertise(service: Service, folder: &Path, headers: &HeaderMap) -> io::Result<Body> {
    let output = stateless(headers)
        .args([service.name(), "--stateless-rpc", "--advertise-refs"])
        .arg(folder)
        .stderr(Stdio::inherit())
        .output()
        .await?;
    if !output.status.success() {
        return Err(io::Error::other(output.status.to_string()));
    }
    // As git-http-backend: version 2 of the protocol has no line of the service.
    let version_2 =
        protocol(headers).is_some_and(|all| all.split(':').any(|one| one == "version=2"));
    let mut body = Vec::new();
    if !version_2 {
        body.extend(pkt(format!("# service=git-{}\n", service.name()).as_bytes()));
        body.extend_from_slice(FLUSH);
    }
    body.extend(output.stdout);
    Ok(Body::from(body))
}

/// The body of a request, with no gzip.
fn plain(headers: &HeaderMap, body: Body) -> Box<dyn AsyncRead + Send + Unpin> {
    let body = StreamReader::new(body.into_data_stream().map_err(io::Error::other));
    let gzip = headers.get(header::CONTENT_ENCODING).is_some_and(|encoding| encoding == "gzip");
    if gzip { Box::new(GzipDecoder::new(body)) } else { Box::new(body) }
}

/// Starts a git command that reads the body of the request, and gives its standard output.
fn start(command: &mut Command, headers: &HeaderMap, body: Body) -> io::Result<ChildStdout> {
    let mut child =
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit()).spawn()?;
    let (Some(mut stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
        return Err(io::Error::other("git has no pipes"));
    };
    let mut body = plain(headers, body);
    tokio::spawn(async move {
        // It fails when the client goes away, or when git ends before it reads all. In the two
        // cases git gets the end of its input here, and it gives the answer.
        let _ = tokio::io::copy(&mut body, &mut stdin).await;
    });
    Ok(stdout)
}

/// The body of an answer, from its first byte: git writes it after it reads the request, and some
/// proxies stop a request that has its answer too early.
async fn streamed(output: impl AsyncRead + Send + Unpin + 'static) -> io::Result<Body> {
    let mut output = BufReader::new(output);
    output.fill_buf().await?;
    Ok(Body::from_stream(ReaderStream::new(output)))
}

async fn fetch(folder: &Path, headers: &HeaderMap, body: Body) -> io::Result<Body> {
    let mut command = stateless(headers);
    command.args(["upload-pack", "--stateless-rpc"]).arg(folder);
    streamed(start(&mut command, headers, body)?).await
}

async fn push<H: Host>(
    server: Arc<Server<H>>,
    repository: RepositoryId,
    folder: &Path,
    (person, email): (String, &str),
    headers: &HeaderMap,
    body: Body,
) -> io::Result<Body> {
    let hooks = server.hooks.path();
    let (verdict, heads) = (NamedTempFile::new_in(hooks)?, NamedTempFile::new_in(hooks)?);
    let mut command = stateless(headers);
    command
        .arg("-c")
        .arg(format!("core.hooksPath={}", hooks.display()))
        .args(["receive-pack", "--stateless-rpc"])
        .arg(folder)
        .env(EMAIL, email)
        .env(VERDICT, verdict.path())
        .env(HEADS, heads.path())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    let mut body = plain(headers, body);
    let (mut client, output) = tokio::io::duplex(BUFFER);
    // A task of its own: when the client goes away, git can still accept the push.
    tokio::spawn(async move {
        let done = async {
            let file = tempfile::tempfile_in(server.repositories.folder())?;
            let mut file = tokio::fs::File::from_std(file);
            tokio::io::copy(&mut body, &mut file).await?;
            file.rewind().await?;
            let _turn = server.turn(&repository).lock_owned().await;
            std::fs::write(heads.path(), heads_text(&server.host.heads(&repository).await?))?;
            let git = command.stdin(file.into_std().await).spawn()?.stdout.take();
            let git = git.ok_or_else(|| io::Error::other("git has no pipes"))?;
            let report = relay(git, &mut client).await?;
            let verdict = Verdict::read(verdict.path())?;
            let last = match verdict {
                Some(Verdict::Refused(reason)) => refusal(&report, &reason)?,
                Some(Verdict::Accepted(moved)) if accepts(&report, &moved.reference)? => {
                    let Move { old, new, reference } = moved;
                    let push = Push { repository, reference, old, new, by: person };
                    let lines = server.host.pushed(push).await;
                    if report.banded {
                        let text: String = lines.iter().map(|line| format!("{line}\n")).collect();
                        send(&mut client, &band(TEXT, text.as_bytes())).await;
                    }
                    report.lines
                }
                _ => report.lines,
            };
            send(&mut client, &last).await;
            io::Result::Ok(())
        };
        if let Err(error) = done.await {
            eprintln!("git receive-pack: {error}");
        }
    });
    streamed(output).await
}

/// Sends `bytes` to the client. A client that is gone does not stop the push.
async fn send(client: &mut DuplexStream, bytes: &[u8]) {
    let _ = client.write_all(bytes).await;
}

/// The end of the answer of `git receive-pack`: what it says of each ref.
struct Report {
    /// The lines, as git wrote them.
    lines: Vec<u8>,
    /// The report itself: `lines` without the side band.
    text: Vec<u8>,
    /// Whether the client asked for the side band.
    banded: bool,
}

/// Sends the progress of git to the client as it comes, and gives the report.
async fn relay(git: ChildStdout, client: &mut DuplexStream) -> io::Result<Report> {
    let mut git = BufReader::new(git);
    let mut report = Report { lines: Vec::new(), text: Vec::new(), banded: false };
    while let Some(line) = read_line(&mut git).await? {
        match line.get(4) {
            // Band 2 is the progress, and an empty band 1 only keeps the connection open.
            Some(&TEXT) => send(client, &line).await,
            Some(&REPORT) if line.len() == 5 => send(client, &line).await,
            Some(&REPORT) => {
                report.banded = true;
                report.text.extend_from_slice(&line[5..]);
                report.lines.extend(line);
            }
            _ => {
                if !report.banded {
                    report.text.extend_from_slice(&line);
                }
                report.lines.extend(line);
            }
        }
    }
    Ok(report)
}

/// Whether git moved the ref.
fn accepts(report: &Report, reference: &str) -> io::Result<bool> {
    let accepted = format!("ok {reference}");
    Ok(payloads(&report.text)?.iter().any(|line| line.trim_ascii_end() == accepted.as_bytes()))
}

/// The report with the reason of the hook at each ref, so that git shows
/// `! [remote rejected] HEAD -> main (main is protected: …)`.
fn refusal(report: &Report, reason: &str) -> io::Result<Vec<u8>> {
    let mut text = Vec::new();
    for line in payloads(&report.text)? {
        let line = String::from_utf8_lossy(line);
        text.extend(pkt(line.replace(DECLINED, reason).as_bytes()));
    }
    text.extend_from_slice(FLUSH);
    Ok(if report.banded { [&band(REPORT, &text), FLUSH].concat() } else { text })
}
