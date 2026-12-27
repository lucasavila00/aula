//! The hosted files of aula (the voices, the G2Ps and the music) in the asset cache, each at `<sha256>/<name>`. A missing
//! file comes from aula's host, or from an aula-cloud install. It gets its place only after the check of its SHA-256, so a
//! file at its place is not checked again.

use std::collections::HashMap;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};

use aula_diagnostic::Diagnostic;
use aula_site::{HostedFile, catalog, download_failure};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::sync::OnceCell;

use crate::host::{Args, Either, Failure, Return, Scope, json, look, settled, write_whole};
use crate::jobs::{self, Done, Promise};
use crate::limits::LOOK;
use crate::network::{Client, Request};
use crate::outside::{self, Going, new_client, new_runtime};
use crate::run::State;
use crate::{Env, Files, Host};

/// The folder where aula keeps its hosted files: `AULA_CACHE`, or `~/.cache/aula/assets`.
#[must_use]
pub fn asset_cache(env: &Env) -> PathBuf {
    match env.variables.get("AULA_CACHE") {
        Some(cache) => cache.into(),
        None => [&env.home, ".cache/aula/assets"].iter().collect(),
    }
}

/// The hosted files of a run.
pub struct Hosted {
    /// The asset cache.
    pub folder: PathBuf,
    /// The files that aula itself writes there.
    pub files: Arc<dyn Files>,
    /// The download of each file that was not there, by its URL. A run asks for a file one time, also after an error.
    downloads: HashMap<String, Arc<OnceCell<Got>>>,
}

/// Whether a file is at its place, or why not.
pub type Got = Result<(), Failed>;

/// Why there is no file.
#[derive(Clone, Debug)]
pub struct Failed {
    pub url: String,
    /// The HTTP status, when it is the reason.
    pub status: Option<u16>,
    pub reason: String,
}

impl Failed {
    /// `cannot download <file> from <url>: <reason>`, with what to do.
    pub fn diagnostic(&self) -> Diagnostic {
        let failure = download_failure(&self.url, &self.reason);
        Diagnostic::error(failure.message).hint(failure.hint)
    }
}

impl Hosted {
    pub fn new(host: &dyn Host) -> Self {
        let folder = asset_cache(&host.env());
        Self { folder, files: host.cache_files(), downloads: HashMap::new() }
    }

    /// The path of `file`.
    pub fn path(&self, file: &HostedFile) -> PathBuf {
        self.folder.join(&file.path)
    }
}

/// The file of `call`. Only the files that aula hosts have a place in the asset cache.
fn of_sha256(HostedCall { sha256, cloud }: &HostedCall) -> Result<HostedFile, Failure> {
    let pin = aula_cdn::HOSTED.iter().find(|pin| pin.sha256 == sha256);
    let pin = pin.ok_or_else(|| format!("aula hosts no file with the SHA-256 {sha256}"))?;
    Ok(aula_site::hosted_file(&catalog::pinned_file(pin), cloud.as_deref()))
}

/// A file that is not at its place.
struct Missing {
    file: HostedFile,
    path: PathBuf,
}

impl Missing {
    /// `None`: the file is there.
    fn new(files: &dyn Files, file: HostedFile, path: PathBuf) -> Option<Self> {
        (!matches!(look(files, &path, true), Ok(Some(_)))).then_some(Self { file, path })
    }

    /// Gets the file with one request, while `going` goes on.
    async fn download(&self, client: &Client, files: &dyn Files, going: &Going) -> Got {
        let HostedFile { url, sha256, .. } = &self.file;
        let failed = |status, reason| Failed { url: url.clone(), status, reason };
        // aula's host answers a request that accepts gzip with no bytes for some files.
        let headers =
            [("User-Agent", "aula"), ("Accept-Encoding", "identity"), ("Connection", "close")];
        let headers = headers.map(|(name, value)| (name.to_owned(), value.to_owned())).into();
        let method = "GET".to_owned();
        let answer = client.fetch(Request { url: url.clone(), method, headers, body: None }).await;
        let answer = answer.map_err(|failure| failed(None, short(failure)))?;
        if !(200..300).contains(&answer.status) {
            return Err(failed(Some(answer.status), format!("HTTP {}", answer.status)));
        }
        if format!("{:x}", Sha256::digest(&answer.body)) != *sha256 {
            return Err(failed(None, "the download has the wrong SHA-256".to_owned()));
        }
        going
            .hold(|| write_whole(files, &self.path, &answer.body))
            .unwrap_or_else(|| Err("the run ended".to_owned().into()))
            .map_err(|failure| failed(None, failure.message))
    }
}

/// The code of `failure` (`ECONNREFUSED`), or its message.
fn short(failure: Failure) -> String {
    failure.code.unwrap_or(failure.message)
}

/// What gets each of `wanted` that is not at its place, while the run goes on. `None`: all are there. With an error, it is
/// that of the first file with one, and the next files are not asked for.
fn downloads(
    state: &mut State,
    wanted: Vec<HostedFile>,
) -> Option<impl FnOnce(Going) -> Pin<Box<dyn Future<Output = Got> + Send>> + Send + 'static> {
    let State { host, files, hosted, outside, .. } = state;
    let missing: Vec<_> = wanted
        .into_iter()
        .filter_map(|file| {
            let path = hosted.path(&file);
            Missing::new(&*hosted.files, file, path)
        })
        .collect();
    let first = missing.first()?;
    let client = outside.client(&mut **host, &**files).map_err(|failure| Failed {
        url: first.file.url.clone(),
        status: None,
        reason: short(failure),
    });
    let missing: Vec<_> = missing
        .into_iter()
        .map(|one| {
            let download = hosted.downloads.entry(one.file.url.clone()).or_default();
            (one, Arc::clone(download))
        })
        .collect();
    let files = Arc::clone(&hosted.files);
    Some(|going: Going| -> Pin<Box<dyn Future<Output = Got> + Send>> {
        Box::pin(async move {
            let client = client?;
            for (one, download) in missing {
                download.get_or_init(|| one.download(&client, &*files, &going)).await.clone()?;
            }
            Ok(())
        })
    })
}

/// Gives a promise to `given`, and calls `then` with it when each of `wanted` is at its place.
pub fn get(
    scope: Scope<'_, '_, '_>,
    given: Return<'_>,
    wanted: Vec<HostedFile>,
    then: impl FnOnce(&mut v8::PinScope<'_, '_>, Promise, Got) + Send + 'static,
) {
    match downloads(State::of(scope), wanted) {
        Some(work) => outside::wait(scope, given, work, then),
        None => {
            if let Some(promise) = jobs::promise(scope, given) {
                then(scope, promise, Ok(()));
            }
        }
    }
}

/// Starts to get `file`, for another thread. The sender goes with no value when the run ends.
pub fn begin(state: &mut State, file: HostedFile) -> Result<Receiver<Got>, Failure> {
    let (send, got) = channel();
    match downloads(state, vec![file]) {
        Some(work) => state.outside.spawn(work, move |made| {
            let _ = send.send(made);
        })?,
        None => {
            let _ = send.send(Ok(()));
        }
    }
    Ok(got)
}

/// Waits for what another thread sends. `None`: the run ended.
pub fn wait<T>(got: &Receiver<T>, ended: impl Fn() -> bool) -> Option<T> {
    loop {
        match got.recv_timeout(LOOK) {
            Ok(got) => return Some(got),
            Err(RecvTimeoutError::Timeout) if !ended() => {}
            Err(_) => return None,
        }
    }
}

/// The argument of `host.hosted`.
#[derive(Deserialize)]
pub struct HostedCall {
    sha256: String,
    /// The origin of the aula-cloud install that has the file.
    cloud: Option<String>,
}

/// `hosted({ sha256, cloud })`: a promise of the path of a hosted file in the asset cache, or of the error of its download.
pub fn hosted(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(call) = json::<HostedCall>(scope, &args, "hosted") else { return };
    let Some(file) = settled(scope, of_sha256(&call)) else { return };
    let path = State::of(scope).hosted.path(&file);
    get(scope, given, vec![file], move |scope, promise, got| {
        let answer = Either::from(got.map(|()| path).map_err(|failed| failed.diagnostic()));
        let answer = serde_json::to_string(&answer).map_err(|error| error.to_string().into());
        jobs::resolve(scope, &promise, answer.map(Done::Json));
    });
}

/// The path of a hosted file, with no isolate.
pub fn hosted_alone(host: &mut dyn Host, call: &HostedCall) -> Result<PathBuf, Diagnostic> {
    let file = of_sha256(call).map_err(|failure| Diagnostic::error(failure.message))?;
    get_alone(host, file)
}

/// Gets `file` with no isolate: its path.
pub fn get_alone(host: &mut dyn Host, file: HostedFile) -> Result<PathBuf, Diagnostic> {
    let hosted = Hosted::new(host);
    let outside = host.files();
    let (files, path) = (Arc::clone(&hosted.files), hosted.path(&file));
    if let Some(missing) = Missing::new(&*files, file, path.clone()) {
        let failed = |failure: Failure| Diagnostic::error(failure.message);
        let client = new_client(host, &*outside).map_err(failed)?;
        let going = Going::default();
        let download = missing.download(&client, &*files, &going);
        let got = new_runtime().map_err(failed)?.block_on(download);
        got.map_err(|failed| failed.diagnostic())?;
    }
    Ok(path)
}
