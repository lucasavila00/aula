//! Git's smart HTTP: `/git/<repository>.git/info/refs`, `git-upload-pack` and `git-receive-pack`.
//! The packs go through in both directions as they come.

use std::collections::HashMap;
use std::future::Future;
use std::io;
use std::num::NonZeroU32;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, PoisonError};

use async_compression::tokio::bufread::GzipDecoder;
use aula_cloud_rules::git::{CommitId, Exchange, RepositoryId, Service, Step};
use axum::body::Body;
use axum::extract::Request;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures_util::TryStreamExt as _;
use tempfile::{NamedTempFile, TempDir};
use tokio::io::{
    AsyncBufReadExt as _, AsyncRead, AsyncSeekExt as _, AsyncWriteExt as _, BufReader, DuplexStream,
};
use tokio::process::{ChildStdout, Command};
use tokio_util::io::{ReaderStream, StreamReader};

use crate::git::{BRANCH, command};
use crate::hook::{
    FILE_LIMIT, FILE_LIMIT_PLACE, HEADS, HOOK, HOOK_EMAIL, Head, VERDICT, Verdict, heads_text,
};
use crate::pkt::{FLUSH, REPORT, TEXT, band, payloads, pkt, read_line};
use crate::repositories::Repositories;

/// The bytes of an answer that wait for a slow client.
const BUFFER: usize = 64 * 1024;
/// What git says of a ref when the hook refuses the push.
const DECLINED: &str = "pre-receive hook declined";

/// An accepted push: a draft moved.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Push {
    /// The repository.
    pub repository: RepositoryId,
    /// The draft: the name of its branch.
    pub draft: String,
    /// Its newest commit now.
    pub commit: CommitId,
    /// The id of the person who pushed.
    pub by: String,
}

/// Who clones or pushes.
#[derive(Clone, Debug)]
pub struct Person {
    /// The id, for [`Push::by`].
    pub id: String,
    /// The email that the committer of each new commit must have.
    pub email: String,
}

/// How large a file of a push can be.
pub struct FileLimit {
    /// The most megabytes (10^6 bytes).
    pub megabytes: NonZeroU32,
    /// The last sentence of the refusal of a larger file: where a person changes the limit.
    pub place: String,
}

/// What [`GitHttp`] asks of the server that uses it.
pub trait Host: Send + Sync + 'static {
    /// Each commit of the repository that was the newest one of a push, with its draft. A push that
    /// `pushed` got is in it when that call ended.
    fn heads(
        &self,
        repository: &RepositoryId,
    ) -> impl Future<Output = io::Result<Vec<Head>>> + Send;

    /// A push moved a draft. The client gets its answer when this ends. It runs also when the
    /// client is gone. It gives the lines that git shows to who pushed, with `remote:` before each one.
    fn pushed(&self, push: Push) -> impl Future<Output = Vec<String>> + Send;

    /// The limit of a file of a push now. A push with a larger file is refused.
    fn file_limit(&self) -> FileLimit;
}

/// The answers to git clients, over HTTP.
pub struct GitHttp<H> {
    repositories: Repositories,
    host: H,
    /// Has the hook (a link to this program) and the verdict of each push that runs.
    hooks: TempDir,
    /// The turn of each repository: one push at a time.
    turns: Mutex<HashMap<RepositoryId, Arc<tokio::sync::Mutex<()>>>>,
}

impl<H: Host> GitHttp<H> {
    /// The answers for the repositories in `repositories`.
    pub fn new(repositories: Repositories, host: H) -> io::Result<Self> {
        let hooks = tempfile::Builder::new().prefix("aula-git-").tempdir()?;
        std::os::unix::fs::symlink(std::env::current_exe()?, hooks.path().join(HOOK))?;
        Ok(Self { repositories, host, hooks, turns: Mutex::default() })
    }

    /// The answer to a request of `person` to a path of `/git/`.
    pub async fn answer(self: Arc<Self>, person: Person, request: Request) -> Response {
        let (parts, body) = request.into_parts();
        let query = parts.uri.query().unwrap_or_default();
        let found = Exchange::of(parts.method.as_str(), parts.uri.path(), query);
        let found = found.and_then(|(name, exchange)| Some((RepositoryId::parse(name)?, exchange)));
        let Some((repository, exchange)) = found else {
            return (StatusCode::NOT_FOUND, "not a git URL of aula-cloud").into_response();
        };
        let done = match self.repositories.find(&repository) {
            None => Err(io::Error::other("there is no such repository")),
            Some(folder) => match exchange {
                Exchange { step: Step::Advertisement, service } => {
                    advertise(service, &folder, &parts.headers).await
                }
                Exchange { step: Step::Result, service: Service::UploadPack } => {
                    fetch(&folder, &parts.headers, body).await
                }
                Exchange { step: Step::Result, service: Service::ReceivePack } => {
                    push(self, repository.clone(), &folder, person, &parts.headers, body).await
                }
            },
        };
        match done {
            Ok(body) => {
                let kind = exchange.content_type();
                ([(header::CONTENT_TYPE, kind.as_str())], body).into_response()
            }
            Err(error) => {
                eprintln!("git {} of {repository}: {error}", exchange.service.name());
                (StatusCode::INTERNAL_SERVER_ERROR, "git failed").into_response()
            }
        }
    }

    /// The lock of the pushes of a repository.
    fn turn(&self, repository: &RepositoryId) -> Arc<tokio::sync::Mutex<()>> {
        let mut turns = self.turns.lock().unwrap_or_else(PoisonError::into_inner);
        turns.entry(repository.clone()).or_default().clone()
    }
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
    server: Arc<GitHttp<H>>,
    repository: RepositoryId,
    folder: &Path,
    Person { id: by, email }: Person,
    headers: &HeaderMap,
    body: Body,
) -> io::Result<Body> {
    let hooks = server.hooks.path();
    let (verdict, heads) = (NamedTempFile::new_in(hooks)?, NamedTempFile::new_in(hooks)?);
    let limit = server.host.file_limit();
    let mut command = stateless(headers);
    command
        .arg("-c")
        .arg(format!("core.hooksPath={}", hooks.display()))
        .args(["receive-pack", "--stateless-rpc"])
        .arg(folder)
        .env(HOOK_EMAIL, email)
        .env(VERDICT, verdict.path())
        .env(HEADS, heads.path())
        .env(FILE_LIMIT, limit.megabytes.to_string())
        .env(FILE_LIMIT_PLACE, limit.place)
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
                Some(Verdict::Accepted { draft, commit }) if accepts(&report, &draft)? => {
                    let push = Push { repository, draft, commit, by };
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

/// Whether git moved the branch of the draft.
fn accepts(report: &Report, draft: &str) -> io::Result<bool> {
    let accepted = format!("ok {BRANCH}{draft}");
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
