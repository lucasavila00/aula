//! The state of the server, and its two origins.

use std::fs::{self, File, TryLockError};
use std::io;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::{Install, Limits};
use aula_git_server::Repositories;
use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware;
use axum::response::Response;
use reqwest::redirect::Policy;
use sqlx::PgPool;
use tokio::sync::{Mutex, Notify, watch};

use crate::answer::{Failure, text};
use crate::bucket::Bucket;
use crate::files::Files;
use crate::issuer::Discovery;
use crate::pages::WebApp;
use crate::project_git::ProjectGit;
use crate::routes::Origins;
use crate::settings::Settings;
use crate::sign_in::Unknown;
use crate::{builds, database, web_app};

/// What a route needs of the install.
pub struct Server {
    pub settings: Settings,
    pub database: PgPool,
    /// The files that the builds keep for themselves.
    pub files: Files,
    /// The files that the viewers load.
    pub bucket: Bucket,
    /// The git repositories of the projects, for the git server and for a build.
    pub repositories: Repositories,
    /// What all else asks of git.
    pub git: ProjectGit,
    /// The network.
    pub http: reqwest::Client,
    /// What the issuer says of itself.
    pub discovery: Discovery,
    pub web_app: web_app::WebApp,
    /// What is the same for each build.
    pub install: Install,
    /// Wakes the queue of the builds (`queue.rs`).
    pub queue: Notify,
    /// Tells who waits that a build ended.
    pub ended: Notify,
    /// The turns of `renew`: a sign-in has the one at its id modulo the length.
    pub refreshes: [Mutex<Option<Unknown>>; 64],
    /// The locks of the CDN files that the server gets: a file has the one at the hash of its key.
    pub mirrors: [Mutex<()>; 64],
    /// The lock of the threads: a message and a publish take it, so a new thread cannot miss the publish.
    pub threads: Mutex<()>,
    /// Whether the server stops: the queue starts no build.
    pub stopping: watch::Sender<bool>,
    /// The lock of the folder `data`. Each task that uses the server keeps it.
    pub _data_lock: File,
}

/// The most memory of a run of the aula program.
const MEMORY: u64 = 4 << 30;
/// The most time of a run of the aula program.
const TIME: Duration = Duration::from_secs(15 * 60);

impl Server {
    /// The server of `settings`, and its folders. The builds whose results are gone are stopped. `queue::start` starts
    /// its builds.
    pub async fn open(settings: Settings, web_app: web_app::WebApp) -> Result<Arc<Self>, Failure> {
        fs::create_dir_all(&settings.data)?;
        let data_lock = lock(&settings.data)?;
        let database = database::open(&settings.database, &settings.database_password).await?;
        let bucket = Bucket::open(&settings.s3, &settings.s3_key).await?;
        let files = Files::open(&settings.builds)?;
        fs::create_dir_all(&settings.repositories)?;
        let repositories = Repositories::open(&settings.repositories, settings.app.root.clone())?;
        let programs = settings.builds.join("programs");
        fs::create_dir_all(&programs)?;
        let http = aula_cloud_build::client().redirect(Policy::none()).build()?;
        let install = Install {
            // The release of a program redirects.
            http: aula_cloud_build::client().build()?,
            registry: settings.sources.npm.clone(),
            releases: settings.sources.releases.clone(),
            programs,
            app: settings.app.root.clone(),
            language: settings.language.clone(),
            limits: Limits { memory: MEMORY, time: TIME },
        };
        let server = Self {
            settings,
            database,
            files,
            bucket,
            git: ProjectGit::new(repositories.clone()),
            repositories,
            http,
            discovery: Discovery::default(),
            web_app,
            install,
            queue: Notify::new(),
            ended: Notify::new(),
            refreshes: std::array::from_fn(|_| Mutex::default()),
            mirrors: std::array::from_fn(|_| Mutex::new(())),
            threads: Mutex::new(()),
            stopping: watch::Sender::default(),
            _data_lock: data_lock,
        };
        builds::stop_without_files(&server).await?;
        Ok(Arc::new(server))
    }
}

/// Takes the lock of the folder `data`, for one server at a time. The system frees it when the process ends, also
/// after a `SIGKILL`. A child process does not get the open file, so it cannot keep the lock.
fn lock(data: &Path) -> Result<File, Failure> {
    let file = File::create(data.join("aula-cloud.lock"))?;
    match file.try_lock() {
        Err(TryLockError::WouldBlock) => Err(format!(
            "another server of aula-cloud uses the folder {}: stop it first, then start this one. In Kubernetes, \
             set `strategy.type: Recreate` in the Deployment",
            data.display()
        )
        .into()),
        done => Ok(done.map(|()| file)?),
    }
}

/// The answer of each request.
pub fn router(server: &Arc<Server>) -> io::Result<Router> {
    let origins = Arc::new(Origins::new(server)?);
    // The two origins are one server: the `Host` header tells them apart.
    let host = server.settings.media.host.clone();
    Ok(Router::new()
        .fallback(async move |request: Request| {
            let asked = request.headers().get(header::HOST);
            if asked.is_some_and(|asked| asked == host.as_str()) {
                origins.media(request).await
            } else {
                origins.app(request).await
            }
        })
        .layer(middleware::map_response(checked_again)))
}

/// Says if the database answers: for a probe, with any `Host`.
pub async fn health(app: WebApp, (): (), _: Request, (): ()) -> Response {
    match database::check(&app.server.database).await {
        Ok(()) => text(StatusCode::OK, "ok"),
        Err(failure) => {
            eprintln!("aula-cloud error: the database gives no answer: {failure}");
            text(
                StatusCode::SERVICE_UNAVAILABLE,
                "the database of aula-cloud gives no answer: its log has the error",
            )
        }
    }
}

/// The browser asks again for each answer that a route does not say how to keep.
async fn checked_again(mut answer: Response) -> Response {
    let again = HeaderValue::from_static(aula_cdn::cache_control("", true));
    answer.headers_mut().entry(header::CACHE_CONTROL).or_insert(again);
    answer
}

#[cfg(test)]
mod tests {
    use std::process::Command;
    use std::thread::sleep;
    use std::time::Instant;

    use super::*;

    #[test]
    fn a_child_process_does_not_keep_the_lock_of_data() {
        let data = tempfile::tempdir().unwrap();
        let first = lock(data.path()).unwrap();
        let mut child = Command::new("sleep").arg("60").spawn().unwrap();
        let error = lock(data.path()).unwrap_err().to_string();
        let says =
            format!("another server of aula-cloud uses the folder {}", data.path().display());
        assert!(error.starts_with(&says), "{error}");
        // The end of a process closes its files, as this does.
        drop(first);
        // A process that another test starts has a copy of each open file until its `exec`, some moments later.
        let start = Instant::now();
        let second = loop {
            let second = lock(data.path());
            if second.is_ok() || start.elapsed() > Duration::from_secs(10) {
                break second;
            }
            sleep(Duration::from_millis(5));
        };
        let runs = child.try_wait().unwrap().is_none();
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(runs);
        second.unwrap();
    }
}
