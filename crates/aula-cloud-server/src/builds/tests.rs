//! Builds of a small repository with the aula program of this checkout, from the push to the player.
//! npm, the CDN and the speech are those of the tests of `crates/aula-cloud-build`.

#[expect(dead_code, reason = "the tests of the build runner use the rest")]
#[path = "../../../aula-cloud-build/tests/support/mod.rs"]
mod support;

use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use aula_git_server::{CommitId, RepositoryId};
use axum::http::{HeaderMap, StatusCode, header};
use reqwest::redirect::Policy;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::net::TcpListener;
use url::Url;

use super::{Pushed, accept, retry};
use crate::grants::{card_url, frame_url};
use crate::server::{Server, router};
use crate::settings::{Limits, Narration, Origin, Provider, Settings, Sources};
use crate::web_app::WebApp;

const ANA: &str = "ana@acme.com";
const VOICE: &str = "cloud-phonon/zoey";

struct Install {
    server: Arc<Server>,
    fakes: support::Server,
    http: reqwest::Client,
}

impl Install {
    /// An install that listens, with a repository `finance`. A person has `hourly` builds in an hour.
    async fn new(hourly: u32) -> Self {
        let mut fakes = support::Server::start().await;
        fakes.keep_program();
        let page = b"<p>the lite player</p>";
        let version = support::version();
        let program = json!({ "version": version, "aulaProgram": { "commit": "" } }).to_string();
        let archive = support::tarball(&[
            ("package/package.json", program.as_bytes()),
            ("package/dist/lite.html", page),
        ]);
        fakes.lock("@beff/aula-cli", &archive, |_| ());
        let sha256 = format!("{:x}", Sha256::digest(page));
        let about = json!({
            "dist": { "tarball": "https://registry.npmjs.org/@beff/aula-cli/-/package-1.0.0.tgz" },
            "aulaPlayer": {
                "lite": "lite.html",
                "files": { "lite.html": { "file": "dist/lite.html", "sha256": sha256 } },
            },
        });
        let path = format!("/registry/@beff/aula-cli/{version}");
        fakes.shared.files.lock().unwrap().insert(path, about.to_string().into_bytes());

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let origin = |host: &str| {
            let host = format!("{host}:{port}");
            let url = format!("http://{host}");
            Origin { root: Url::parse(&url).unwrap(), url, host }
        };
        let limits = Limits {
            builds_per_person_per_hour: hourly.try_into().unwrap(),
            builds_at_once: 1.try_into().unwrap(),
        };
        let settings = Settings {
            app: origin("127.0.0.1"),
            media: origin("localhost"),
            issuer: "http://issuer.test".to_owned(),
            client_id: "aula".to_owned(),
            client_secret: "secret".to_owned(),
            data: fakes.at("data"),
            builds: fakes.at("builds"),
            language: "en".to_owned(),
            narration: Narration {
                provider: Provider::PhononNative,
                url: fakes.install.app.clone(),
            },
            limits,
            sources: Sources {
                npm: fakes.install.registry.clone(),
                releases: fakes.install.releases.clone(),
                cdn: fakes.install.app.clone(),
            },
        };
        let server = Server::open(settings, web_app()).await.unwrap();
        // The program of this checkout is in no release.
        let kept = server.install.programs.join(format!("aula-{version}"));
        std::os::unix::fs::symlink(support::aula(), kept).unwrap();
        let app = router(server.clone());
        tokio::spawn(async move { axum::serve(listener, app).await });
        server.repositories.create(&finance()).unwrap();
        fakes.files = {
            let mut files = support::repository(Some(&server.settings.app.url));
            for name in ["package.json", "package-lock.json"] {
                files.insert(name.to_owned(), fakes.files[name].clone());
            }
            files
        };
        let http = reqwest::Client::builder().redirect(Policy::none()).build().unwrap();
        let mut install = Self { server, fakes, http };
        install.narrator(VOICE);
        install
    }

    fn narrator(&mut self, voice: &str) {
        let theme = format!(
            "export default {{ narration: {{ narrator: \"{voice}\", preNarrators: [\"{voice}\"] }} }};"
        );
        self.fakes.files.insert("theme.ts".to_owned(), theme);
    }

    /// Commits the files of the repository, pushes them and starts their build: the commit.
    async fn push(&self) -> String {
        let (repository, commit) = self.fakes.commit(|_| ());
        let bare = self.server.settings.data.join("repositories/finance.git");
        let refs = format!("{commit}:refs/heads/draft");
        let pushed = Command::new("git")
            .args(["--git-dir", repository.to_str().unwrap(), "push", "--quiet"])
            .args([bare.to_str().unwrap(), &refs])
            .status();
        assert!(pushed.unwrap().success());
        self.accept(&commit).await;
        commit
    }

    async fn accept(&self, commit: &str) {
        let pushed = Pushed {
            repository: finance(),
            branch: "draft".to_owned(),
            commit: CommitId::parse(commit).unwrap(),
            person: ANA.to_owned(),
        };
        accept(&self.server, pushed).await.unwrap();
    }

    /// The build `id` when it ended: its state and its error.
    async fn ended(&self, id: &str) -> (String, String) {
        loop {
            let (state, error): (String, Option<String>) =
                sqlx::query_as("SELECT state, error FROM builds WHERE id = ?")
                    .bind(id)
                    .fetch_one(&self.server.database)
                    .await
                    .unwrap();
            if !["accepted", "queued", "running"].contains(&&*state) {
                return (state, error.unwrap_or_default());
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    async fn get(&self, url: &str, headers: &[(&str, &str)]) -> (StatusCode, HeaderMap, Vec<u8>) {
        let mut request = self.http.get(url);
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let answer = request.send().await.unwrap();
        let (status, headers) = (answer.status(), answer.headers().clone());
        (status, headers, answer.bytes().await.unwrap().into())
    }
}

fn finance() -> RepositoryId {
    RepositoryId::parse("finance").unwrap()
}

fn web_app() -> WebApp {
    WebApp {
        folder: Path::new("/none").to_owned(),
        version: "2.0.0".to_owned(),
        aula: support::version(),
        commit: "f".repeat(40),
        document: String::new(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_push_gives_a_video_that_a_person_with_a_grant_watches() {
    let install = Install::new(10).await;
    let commit = install.push().await;
    install.accept(&commit).await;
    let id = format!("finance@{commit}/1");
    let result = || {
        fs::read_to_string(install.server.settings.builds.join(format!("files/builds/{id}.json")))
    };
    assert_eq!(install.ended(&id).await.0, "passed", "{:?}", result());
    let result: Value = serde_json::from_str(&result().unwrap()).unwrap();
    let steps: Vec<_> = result["steps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|step| step["step"].as_str().unwrap())
        .collect();
    assert_eq!(
        steps,
        [
            "wait",
            "git checkout",
            "npm ci",
            "aula program",
            "aula check",
            "aula build",
            "hosted files",
            "store",
            "narration",
        ]
    );
    let speech = install.fakes.shared.requests.lock().unwrap().iter().any(|request| {
        request.starts_with(&format!(
            "POST /speech?voice={}&language=en",
            VOICE[6..].replace('/', "%2F")
        ))
    });
    assert!(speech, "the speech server gets the voice with no `cloud-`");
    let site = result["site"].as_str().unwrap();

    // A site with no grant and no cookie, or with those of another site, is refused.
    let media = install.server.settings.media.url.clone();
    let page = format!("{media}/s/{site}/");
    let (status, _, body) = install.get(&page, &[]).await;
    assert_eq!((status, &*body), (StatusCode::FORBIDDEN, &b"sign in to watch this video"[..]));
    let other = "a".repeat(52);
    let grant = frame_url(&install.server, &other, "").await.unwrap();
    let grant = grant.split_once('?').unwrap().1;
    assert_eq!(install.get(&format!("{page}?{grant}"), &[]).await.0, StatusCode::FORBIDDEN);

    // A grant works one time, and gives the cookie of the site.
    let grant = frame_url(&install.server, site, "").await.unwrap();
    let (status, headers, _) = install.get(&format!("{grant}&t=4"), &[]).await;
    assert_eq!(status, StatusCode::FOUND);
    assert_eq!(headers[header::LOCATION], format!("/s/{site}/?t=4").as_str());
    let set = headers[header::SET_COOKIE].to_str().unwrap();
    assert!(set.contains(&format!("; Path=/s/{site}/; ")) && set.contains("HttpOnly"), "{set}");
    let cookie = [("cookie", set.split_once(';').unwrap().0)];
    assert_eq!(install.get(&grant, &[]).await.0, StatusCode::FORBIDDEN);
    let old = frame_url(&install.server, site, "").await.unwrap();
    sqlx::query("UPDATE media_grants SET expires_at = expires_at - 60")
        .execute(&install.server.database)
        .await
        .unwrap();
    assert_eq!(install.get(&old, &[]).await.0, StatusCode::FORBIDDEN);

    // The files of the site.
    let (status, headers, body) = install.get(&page, &cookie).await;
    assert_eq!(
        (status, &headers[header::CONTENT_TYPE] == "text/html; charset=utf-8"),
        (StatusCode::OK, true)
    );
    let part = install.get(&page, &[cookie[0], ("range", "bytes=1-4")]).await;
    assert_eq!((part.0, &*part.2), (StatusCode::PARTIAL_CONTENT, &body[1..5]));
    let tag = headers[header::ETAG].to_str().unwrap();
    let known = install.get(&page, &[cookie[0], ("if-none-match", tag)]).await;
    assert_eq!(known.0, StatusCode::NOT_MODIFIED);
    let (_, headers, host) = install.get(&format!("{page}aula-host.json"), &cookie).await;
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    let host: Value = serde_json::from_slice(&host).unwrap();
    assert_eq!(host["narration"]["narrators"][0]["id"], VOICE);
    assert_eq!(host["narration"]["videos"]["one"]["narrator"], VOICE);
    for cue in fs::read_dir(install.server.settings.builds.join("files/aula-cue")).unwrap() {
        let cue = cue.unwrap().file_name().into_string().unwrap();
        let url = format!("{page}aula-cue/{cue}");
        assert_eq!(install.get(&url, &cookie).await.0, StatusCode::OK);
        assert_eq!(install.get(&url, &[]).await.0, StatusCode::FORBIDDEN);
    }
    let lite = install.get(&format!("{page}aula-npm/lite.html"), &[]).await;
    assert_eq!((lite.0, &*lite.2), (StatusCode::OK, &b"<p>the lite player</p>"[..]));

    // The card of a chat has no cookie.
    let card = card_url(&install.server, site, "").unwrap();
    let (status, headers, _) = install.get(&card, &[]).await;
    assert_eq!(
        (status, &headers[header::ACCESS_CONTROL_ALLOW_ORIGIN] == "*"),
        (StatusCode::OK, true)
    );
    let wrong = card.replace(site, &other);
    assert_eq!(install.get(&wrong, &[]).await.0, StatusCode::FORBIDDEN);

    // The same commit again: the audio and the player are in the store.
    install.fakes.shared.requests.lock().unwrap().clear();
    let next = retry(&install.server, &id, ANA.to_owned()).await.unwrap().unwrap();
    assert_eq!(next, format!("finance@{commit}/2"));
    assert_eq!(install.ended(&next).await.0, "passed");
    let requests = install.fakes.shared.requests.lock().unwrap().clone();
    assert!(!requests.iter().any(|request| request.contains("/speech")), "{requests:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_does_not_run_or_pass_says_why() {
    let mut install = Install::new(2).await;
    install.narrator("cloud-aura2/pandora");
    let commit = install.push().await;
    let id = format!("finance@{commit}/1");
    let active = retry(&install.server, &id, ANA.to_owned()).await.unwrap().unwrap_err();
    assert!(active.contains("has a build that is not ended"), "{active}");
    let (state, error) = install.ended(&id).await;
    assert_eq!(state, "failed");
    assert!(error.contains("asks for the narrator cloud-aura2/pandora: choose a voice"), "{error}");
    assert!(retry(&install.server, "finance@0/1", ANA.to_owned()).await.unwrap().is_err());

    // The server stops while a build runs. The next start ends it.
    sqlx::query("UPDATE builds SET state = 'running', ended_at = NULL")
        .execute(&install.server.database)
        .await
        .unwrap();
    let result = install.server.settings.builds.join(format!("files/builds/{id}.json"));
    fs::remove_file(result).unwrap();
    super::stop_interrupted(&install.server).await.unwrap();
    let (state, error) = install.ended(&id).await;
    assert_eq!(state, "stopped");
    assert!(error.contains("the server stopped"), "{error}");

    // The two builds of this hour, then one more.
    let second = retry(&install.server, &id, ANA.to_owned()).await.unwrap().unwrap();
    assert_eq!(install.ended(&second).await.0, "failed");
    let third = retry(&install.server, &second, ANA.to_owned()).await.unwrap().unwrap();
    let (state, error) = install.ended(&third).await;
    assert_eq!(state, "refused");
    assert_eq!(
        error,
        format!("Build limit reached: 2 builds in one hour (buildsPerPersonPerHour) for {ANA}.")
    );
}
