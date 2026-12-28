//! The speech server in front of the real one, which can cost money (`docs/contracts/speech-server.md`). Only this
//! module of aula-cloud asks the real one. It keeps each sentence in the volume `builds`, so an install pays for a
//! sentence one time: for a build, or for a narration URL.
//!
//! A build asks it at `/narrator/<secret>`, on the listener of the calls. Each program in the network of the server
//! reaches that listener, and a build has no token. So each build gets a random secret, which works until its end.
//!
//! Only `speechRequestsAtOnce` new sentences ask the real one at the same time (`turns.rs`). Another one waits for `WAIT`
//! at most, and then gets the answer `202`: ask again. So the wait for a turn does not use the time that the aula program,
//! the frontend server and a proxy give to an answer, and each answer that comes late is of the real speech server.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, ErrorKind, Write as _};
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use aula_cloud_s2s_contract::{AskSpeech, SpeechRefusal, answered};
use aula_cloud_store::runs::RunId;
use aula_cloud_store::{Failure, random};
use aula_contract::{ServerVoice, SpeechRequest};
use aula_diagnostic::causes;
use aula_site::catalog::server_voices;
use axum::body::Body;
use axum::extract::{self, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse as _, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use reqwest::redirect::Policy;
use reqwest::{Client, RequestBuilder};
use serde::Serialize;
use sha2::{Digest as _, Sha256};
use tokio::sync::{OwnedMutexGuard, OwnedSemaphorePermit};
use tokio::time::timeout;
use url::Url;

use crate::GitBuild;
use crate::turns::{Locks, Turns};

/// The most time of an answer of the speech server. The aula program and the frontend server wait for 5 minutes: more than
/// this time and `WAIT`. So they get this error.
const MOST: Duration = Duration::from_secs(4 * 60);
/// The most time that a request waits for its turn.
const WAIT: Duration = Duration::from_secs(30);
/// The list of a speech server that is not there.
const NO_VOICES: &[u8] = br#"{"voices":[]}"#;

/// An answer to a request of the contract.
type Answer = Result<Vec<u8>, SpeechRefusal>;

/// What `GitBuild` keeps for the speech.
pub struct Speech {
    http: Client,
    /// `speechServerUrl` of the settings.
    server: Option<Url>,
    /// The folder of the sentences: `<hash>.wav`.
    sounds: PathBuf,
    /// The last list of the voices. It gives the versions.
    voices: Mutex<Option<Vec<ServerVoice>>>,
    /// The sentences that a request makes now, by their hash.
    making: Locks,
    /// Who can ask the speech server now.
    turns: Turns,
    /// The builds that run, by their secret.
    builds: Mutex<HashMap<String, RunId>>,
}

/// Who asks for a sentence. A new one adds to the numbers of its row.
enum Asker {
    Build(RunId),
    NarrationUrl(i64),
}

impl Asker {
    /// Its name in the line of `Turns`.
    fn name(&self) -> String {
        match self {
            Self::Build(id) => format!("run {id}"),
            Self::NarrationUrl(id) => format!("narration URL {id}"),
        }
    }
}

/// A new sentence that can ask the speech server now.
struct New {
    /// Its file.
    file: PathBuf,
    /// No other request makes it.
    _own: OwnedMutexGuard<()>,
    _place: OwnedSemaphorePermit,
}

/// What a request finds at the end of its wait.
enum Found {
    /// The sound of the sentence.
    Kept(Vec<u8>),
    New(New),
}

/// What the name of a sentence comes from.
#[derive(Serialize)]
struct Named<'a> {
    text: &'a str,
    version: &'a str,
    voice: &'a str,
}

/// The secret of a build that runs. Its drop ends it.
pub struct BuildSecret<'a> {
    speech: &'a Speech,
    secret: String,
}

impl BuildSecret<'_> {
    /// The URL of the speech server of the build, in the server that listens at `port`.
    pub fn url(&self, port: u16) -> Result<Url, url::ParseError> {
        Url::parse(&format!("http://127.0.0.1:{port}/narrator/{}", self.secret))
    }
}

impl Drop for BuildSecret<'_> {
    fn drop(&mut self) {
        locked(&self.speech.builds).remove(&self.secret);
    }
}

/// Each change of these values is one statement, so a panic leaves them whole.
fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

const fn refusal(status: StatusCode, why: String) -> SpeechRefusal {
    SpeechRefusal { status: status.as_u16(), retry_after: None, why }
}

impl Speech {
    pub fn open(
        server: Option<Url>,
        at_once: NonZeroU32,
        sounds: PathBuf,
    ) -> Result<Self, Failure> {
        fs::create_dir_all(&sounds)?;
        Ok(Self {
            http: aula_cloud_build::client().redirect(Policy::none()).timeout(MOST).build()?,
            server,
            sounds,
            voices: Mutex::default(),
            making: Locks::default(),
            turns: Turns::new(at_once),
            builds: Mutex::default(),
        })
    }

    /// A secret for the build `id`, or `None` when the install has no speech server.
    pub fn of_build(&self, id: RunId) -> Result<Option<BuildSecret<'_>>, Failure> {
        if self.server.is_none() {
            return Ok(None);
        }
        let secret = random()?;
        locked(&self.builds).insert(secret.clone(), id);
        Ok(Some(BuildSecret { speech: self, secret }))
    }

    /// The list of the speech server, as it gives it.
    async fn list(&self) -> Answer {
        let Some(server) = &self.server else { return Ok(NO_VOICES.to_vec()) };
        let list = ask(self.http.get(url(server, "voices"))).await?;
        // The one who asks reads the list too, and says what is wrong.
        if let Ok(voices) = server_voices(&list) {
            *locked(&self.voices) = Some(voices);
        }
        Ok(list)
    }

    /// The version of `voice` in the last list.
    async fn version(&self, voice: &str) -> Result<String, SpeechRefusal> {
        // The first sentence after a start of the server.
        if locked(&self.voices).is_none() {
            self.list().await?;
        }
        let voices = locked(&self.voices);
        let known = voices.iter().flatten().find(|one| one.voice.id == voice);
        known.map(|one| one.version.clone()).ok_or_else(|| {
            let why = format!("the speech server of aula-cloud does not have the voice {voice}");
            refusal(StatusCode::NOT_FOUND, why)
        })
    }

    /// The sentence `name`: its sound, or the turn of `asker` to make it.
    async fn find(&self, name: &str, asker: &Asker) -> io::Result<Found> {
        let own = self.making.lock(name).await;
        let file = self.sounds.join(format!("{name}.wav"));
        match tokio::fs::read(&file).await {
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            read => return Ok(Found::Kept(read?)),
        }
        let place = self.turns.take(&asker.name()).await;
        Ok(Found::New(New { file, _own: own, _place: place }))
    }
}

/// The URL of `path` of the speech server at `server`.
fn url(server: &Url, path: &str) -> String {
    format!("{}/{path}", server.as_str().trim_end_matches('/'))
}

/// The answer of the speech server to `request`. Each status that is not `200` is a refusal.
async fn ask(request: RequestBuilder) -> Answer {
    // Its URL is of the private network, and a person outside can read this text.
    let lost = |error: reqwest::Error| {
        let why = format!("the speech server gives no answer: {}", causes(&error.without_url()));
        refusal(StatusCode::BAD_GATEWAY, why)
    };
    let answer = request.send().await.map_err(lost)?;
    let status = answer.status();
    let retry_after = answer.headers().get("retry-after");
    let retry_after = retry_after.and_then(|after| Some(after.to_str().ok()?.to_owned()));
    let body = answer.bytes().await.map_err(lost)?;
    if status == StatusCode::OK {
        return Ok(body.into());
    }
    let why = String::from_utf8_lossy(&body).into_owned();
    Err(SpeechRefusal { status: status.as_u16(), retry_after, why })
}

/// The sound of a sentence. Only a new one asks the speech server, one time: the aula program asks again. When the one who
/// asks goes away, a sentence that waits for its turn is not made, and one that has its turn is.
async fn sentence(
    server: Arc<GitBuild>,
    asker: Asker,
    request: SpeechRequest,
) -> Result<Answer, Failure> {
    let speech = &server.speech;
    let SpeechRequest { voice, text } = &request;
    let version = match speech.version(voice).await {
        Ok(version) => version,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let named = serde_json::to_vec(&Named { text, version: &version, voice })?;
    let name = format!("{:x}", Sha256::digest(named));
    let mut stopping = server.stopping.subscribe();
    let found = tokio::select! {
        found = timeout(WAIT, speech.find(&name, &asker)) => found.ok(),
        // A server that stops starts no sentence.
        _ = stopping.wait_for(|stops| *stops) => None,
    };
    match found {
        Some(Ok(Found::Kept(sound))) => Ok(Ok(sound)),
        Some(Ok(Found::New(new))) => {
            tokio::spawn(make(server.clone(), asker, request, new)).await?
        }
        Some(Err(error)) => Err(error.into()),
        None => Ok(Err(SpeechRefusal {
            status: StatusCode::ACCEPTED.as_u16(),
            retry_after: Some("1".to_owned()),
            why: "the sentence waits for its turn at the speech server: ask again".to_owned(),
        })),
    }
}

/// Asks the speech server for the sentence `new`, and keeps its sound.
async fn make(
    server: Arc<GitBuild>,
    asker: Asker,
    request: SpeechRequest,
    new: New,
) -> Result<Answer, Failure> {
    let speech = &server.speech;
    let Some(url_of) = &speech.server else {
        return Err("a voice of no speech server has a version".into());
    };
    let body = serde_json::to_vec(&request)?;
    let asked = speech.http.post(url(url_of, "speech")).body(body);
    let sound = match ask(asked.header("content-type", "application/json")).await {
        Ok(sound) => sound,
        Err(refusal) => return Ok(Err(refusal)),
    };
    if !(sound.starts_with(b"RIFF") && sound.get(8..12) == Some(b"WAVE")) {
        let why = "the speech server gave a file that is not a WAV file".to_owned();
        return Ok(Err(refusal(StatusCode::BAD_GATEWAY, why)));
    }
    let file = new.file.clone();
    let sound = tokio::task::spawn_blocking(move || keep(&file, &sound).map(|()| sound)).await??;
    count(&server, &asker, &request.text).await?;
    Ok(Ok(sound))
}

/// Writes `sound` at `file`. A file with that name is complete.
fn keep(file: &Path, sound: &[u8]) -> io::Result<()> {
    let new = file.with_extension("new");
    let mut written = File::create(&new)?;
    written.write_all(sound)?;
    written.sync_all()?;
    fs::rename(new, file)
}

/// Adds the new sentence `text` to the numbers of the row of `asker`.
async fn count(server: &GitBuild, asker: &Asker, text: &str) -> Result<(), Failure> {
    let characters = i64::try_from(text.chars().count())?;
    let count = match asker {
        Asker::Build(id) => sqlx::query!(
            "UPDATE builds SET new_sentences = new_sentences + 1, new_characters = new_characters + $1
             WHERE task = (SELECT task FROM runs WHERE id = $2)",
            characters,
            id.key(),
        ),
        Asker::NarrationUrl(id) => sqlx::query!(
            "UPDATE narration_urls SET sentences = sentences + 1, characters = characters + $1
             WHERE id = $2",
            characters,
            id,
        ),
    };
    count.execute(&server.store.database).await?;
    Ok(())
}

/// The answer to the frontend server.
pub async fn of_url(server: Arc<GitBuild>, asked: AskSpeech) -> Result<Answer, Failure> {
    match asked {
        AskSpeech::Voices => Ok(server.speech.list().await),
        AskSpeech::Sentence { narration_url, voice, text } => {
            sentence(server, Asker::NarrationUrl(narration_url), SpeechRequest { voice, text })
                .await
        }
    }
}

/// The two requests of the builds.
pub fn router() -> Router<Arc<GitBuild>> {
    Router::new()
        .route("/narrator/{secret}/voices", get(voices))
        .route("/narrator/{secret}/speech", post(speech))
}

async fn voices(
    State(server): State<Arc<GitBuild>>,
    extract::Path(secret): extract::Path<String>,
) -> Response {
    if !locked(&server.speech.builds).contains_key(&secret) {
        return StatusCode::NOT_FOUND.into_response();
    }
    answered("application/json", server.speech.list().await).map(Body::from)
}

async fn speech(
    State(server): State<Arc<GitBuild>>,
    extract::Path(secret): extract::Path<String>,
    Json(request): Json<SpeechRequest>,
) -> Response {
    let Some(id) = locked(&server.speech.builds).get(&secret).cloned() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match sentence(server, Asker::Build(id), request).await {
        Ok(answer) => answered("audio/wav", answer).map(Body::from),
        Err(failure) => {
            eprintln!("aula-cloud error: the speech of a build: {}", causes(&*failure));
            let why = "the log of aula-cloud-git-build has the error";
            (StatusCode::INTERNAL_SERVER_ERROR, why).into_response()
        }
    }
}
