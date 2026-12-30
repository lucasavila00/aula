//! The hosted files of aula (the voices, the G2Ps and the music) in the asset cache, each at `cdn/<sha256>/<name>`. A missing
//! file comes from aula's host, or from an aula-cloud install. It gets its place only after the check of its SHA-256, so a
//! file at its place is not checked again.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;

use aula_cdn::HOSTED_ORIGIN;
use aula_diagnostic::Diagnostic;
use aula_site::{CDN_FOLDER, HostedFile, SITE_CDN, catalog};
use futures_util::future::{BoxFuture, FutureExt, Shared, ready, try_join_all};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::sync::OnceCell;

use crate::host::{Failure, is_there, write_whole};
use crate::network::{Client, Request};
use crate::outside::{Going, new_client, new_runtime};
use crate::run::State;
use crate::{Env, Files, Host};

/// The folder where aula keeps its hosted files and its results, for a command with these `variables` in the home folder
/// `home`: `AULA_CACHE`, or `~/.cache/aula/assets`.
#[must_use]
pub fn asset_cache(home: &str, variables: &BTreeMap<String, String>) -> PathBuf {
    match variables.get("AULA_CACHE") {
        Some(cache) => cache.into(),
        None => [home, ".cache/aula/assets"].iter().collect(),
    }
}

/// The folder of the hosted files in the asset cache. The code of a project can read it.
#[must_use]
pub fn cdn_files(env: &Env) -> PathBuf {
    asset_cache(&env.home, &env.variables).join(CDN_FOLDER)
}

/// The origin from which a command gets the hosted files when it trusts only its person: the server of `Env::cloud`, or
/// aula's host. The `cloud` of `aula.json` does not count here, because the project chooses it.
#[must_use]
pub fn hosted_origin(env: &Env) -> &str {
    env.cloud.as_deref().unwrap_or(HOSTED_ORIGIN)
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
    pub reason: String,
    pub hint: Cow<'static, str>,
}

/// What to do about each failure but a file that an install does not have.
const TRY_AGAIN: &str =
    "check the network, and run the command again; if it fails again, report it";

/// Why an aula-cloud install answers 404 for `file`, and what to do: it does not have the files of aula `version`. `None`: the
/// file is of aula's own host.
fn not_in_install(file: &HostedFile, version: &str) -> Option<Failed> {
    let HostedFile { url, key, .. } = file;
    let install = url.strip_suffix(&format!("/{SITE_CDN}{key}"))?;
    (install != HOSTED_ORIGIN).then(|| Failed {
        url: url.clone(),
        reason: format!(
            "HTTP 404: the install at {install} does not have the files of aula {version}"
        ),
        hint: format!(
            "update the install to aula {version} first; until then, a command on your computer works with --cloud {HOSTED_ORIGIN}"
        )
        .into(),
    })
}

impl Failed {
    /// `cannot download <file> from <url>: <reason>`, with what to do.
    pub fn diagnostic(&self) -> Diagnostic {
        let Failed { url, reason, hint } = self;
        let file = url.rsplit('/').next().unwrap_or(url);
        Diagnostic::error(format!("cannot download {file} from {url}: {reason}")).hint(&**hint)
    }
}

impl Hosted {
    pub fn new(host: &dyn Host) -> Self {
        let env = host.env();
        let folder = asset_cache(&env.home, &env.variables);
        Self { folder, files: host.own_files(), downloads: HashMap::new() }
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
        (!is_there(files, &path)).then_some(Self { file, path })
    }

    /// Gets the file with one request, while `going` goes on. `version` is that of the aula whose command needs the file.
    async fn download(
        &self,
        client: &Client,
        files: &dyn Files,
        going: &Going,
        version: Option<&str>,
    ) -> Got {
        let HostedFile { url, sha256, .. } = &self.file;
        let failed = |reason| Failed { url: url.clone(), reason, hint: TRY_AGAIN.into() };
        let headers = vec![("Connection".to_owned(), "close".to_owned())];
        let method = "GET".to_owned();
        let answer = client.fetch(Request { url: url.clone(), method, headers, body: None }).await;
        let answer = answer.map_err(|failure| failed(failure.message))?;
        if answer.status == 404
            && let Some(failed) = version.and_then(|version| not_in_install(&self.file, version))
        {
            return Err(failed);
        }
        if !(200..300).contains(&answer.status) {
            return Err(failed(format!("HTTP {}", answer.status)));
        }
        if format!("{:x}", Sha256::digest(&answer.body)) != *sha256 {
            return Err(failed("the download has the wrong SHA-256".to_owned()));
        }
        going
            .hold(|| write_whole(files, &self.path, &answer.body))
            .unwrap_or_else(|| Err("the run ended".to_owned().into()))
            .map_err(|failure| failed(failure.message))
    }
}

/// What gets each of `wanted` that is not at its place, while the run goes on. `None`: all are there. With an error, it is
/// that of the first file with one, and the next files are not asked for.
fn downloads(
    state: &mut State,
    wanted: Vec<HostedFile>,
) -> Option<impl FnOnce(Going) -> Pin<Box<dyn Future<Output = Got> + Send>> + Send + 'static> {
    let State { host, files, hosted, outside, version, .. } = state;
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
        reason: failure.message,
        hint: TRY_AGAIN.into(),
    });
    let missing: Vec<_> = missing
        .into_iter()
        .map(|one| {
            let download = hosted.downloads.entry(one.file.url.clone()).or_default();
            (one, Arc::clone(download))
        })
        .collect();
    let files = Arc::clone(&hosted.files);
    let version = Arc::clone(version);
    Some(move |going: Going| -> Pin<Box<dyn Future<Output = Got> + Send>> {
        Box::pin(async move {
            let client = client?;
            for (one, download) in missing {
                download
                    .get_or_init(|| one.download(&client, &*files, &going, Some(&version)))
                    .await
                    .clone()?;
            }
            Ok(())
        })
    })
}

/// A file that can still be on its way. Each work that needs it awaits it.
pub type Arrival = Shared<BoxFuture<'static, Got>>;

/// Starts to get `file`, for the future of the command.
pub fn begin(state: &mut State, file: HostedFile) -> Result<Arrival, Failure> {
    let got = match downloads(state, vec![file]) {
        Some(work) => state.outside.spawn(work)?,
        None => ready(Ok(())).boxed(),
    };
    Ok(got.shared())
}

/// The argument of `aula --host hosted`.
#[derive(Deserialize)]
pub struct HostedCall {
    sha256: String,
    /// The origin of the aula-cloud install that has the file.
    cloud: Option<String>,
}

/// The path of a hosted file, with no isolate.
pub fn hosted_alone(host: &mut dyn Host, call: &HostedCall) -> Result<PathBuf, Diagnostic> {
    let file = of_sha256(call).map_err(|failure| Diagnostic::error(failure.message))?;
    get_alone(host, file)
}

/// Gets `file` with no isolate: its path.
pub fn get_alone(host: &mut dyn Host, file: HostedFile) -> Result<PathBuf, Diagnostic> {
    let path = Hosted::new(host).path(&file);
    get_all_alone(host, vec![file]).map(|_| path)
}

/// Gets `files` with no isolate, at the same time: the path of each one.
pub fn get_all_alone(
    host: &mut dyn Host,
    files: Vec<HostedFile>,
) -> Result<Vec<PathBuf>, Diagnostic> {
    let hosted = Hosted::new(host);
    let outside = host.files();
    let paths: Vec<_> = files.iter().map(|file| hosted.path(file)).collect();
    let wanted = files.into_iter().zip(paths.clone());
    let missing: Vec<_> =
        wanted.filter_map(|(file, path)| Missing::new(&*hosted.files, file, path)).collect();
    if !missing.is_empty() {
        let failed = |failure: Failure| Diagnostic::error(failure.message);
        let client = new_client(host, &*outside).map_err(failed)?;
        let going = Going::default();
        let download = |one| Missing::download(one, &client, &*hosted.files, &going, None);
        let got = try_join_all(missing.iter().map(download));
        new_runtime().map_err(failed)?.block_on(got).map_err(|failed| failed.diagnostic())?;
    }
    Ok(paths)
}
