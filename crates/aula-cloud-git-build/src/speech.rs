//! The speech server in front of the real ones, those of `speechServers`, which can cost money
//! (`docs/contracts/speech-server.md`). Only this module of aula-cloud asks the real ones, and knows that there can be more
//! than one. It gives one list of their voices, and asks for a sentence only the server of its voice. It keeps each sentence in the volume `builds`, so an install pays for a
//! sentence one time: for a build, or for a narration URL. The list also has the voices of aula, which this server speaks
//! itself (`own_voices.rs`).
//!
//! A build asks it at `/narrator/<secret>`, on the listener of the calls. Each program in the network of the server
//! reaches that listener, and a build has no token. So each build gets a random secret, which works until its end.
//!
//! Only `speechRequestsAtOnce` new sentences ask the real ones at the same time, all the servers together (`turns.rs`). Another one waits for `WAIT`
//! at most, and then gets the answer `202`: ask again. So the wait for a turn does not use the time that the aula program,
//! the frontend server and a proxy give to an answer, and each answer that comes late is of a real speech server.
//!
//! Each answer has a row in `speech_calls`, with its person and its cost. Only `202` and `429`, which say to ask again, and the
//! voices of aula, which are free, have none. This server has no limit of a person: the frontend server checks it before it asks (`docs/adr/34-cloud-rate-limits.md`).

use std::collections::{BTreeMap, HashMap};
use std::io::Write as _;
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use aula_cloud_rules::SpeechResult;
use aula_cloud_rules::s2s::{AskSpeech, SpeechAnswer, SpeechRefusal, answered};
use aula_cloud_store::runs::RunId;
use aula_cloud_store::{Failure, random};
use aula_contract::{
    Dollars, NarrationLanguage, SPEECH_COST, ServerVoice, ServerVoices, SpeechRequest, WordSounds,
};
use aula_diagnostic::{causes, duration_text};
use aula_voices::{own_voices, voices_of_others};
use axum::body::Body;
use axum::extract::{self, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse as _, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use cached_dag::{Claim, Disk, LockFiles, Making, claim, kept_file};
use futures_util::future::join_all;
use reqwest::redirect::Policy;
use reqwest::{Client, RequestBuilder};
use serde::Serialize;
use tokio::sync::{OnceCell, oneshot};
use tokio::task::JoinHandle;
use tokio::time::timeout;
use url::Url;

use crate::GitBuild;
use crate::own_voices::Failed;
use crate::s2s::failed;
use crate::turns::Turns;

/// The most time of an answer of the speech server. The aula program and the frontend server wait for 5 minutes: more than
/// this time and `WAIT`. So they get this error.
const MOST: Duration = Duration::from_secs(4 * 60);
/// The most time that a request waits for its turn.
const WAIT: Duration = Duration::from_secs(30);
/// The most time of the check of a voice of a last list. With `MOST` and `WAIT`, it is less than the 5 minutes.
const CHECK: Duration = Duration::from_secs(20);

/// A speech server of the config.
#[derive(Clone)]
struct RealServer {
    /// Its name in the config.
    name: String,
    /// Its URL is of the private network, and a person outside can read an error: no error has it.
    url: Url,
}

/// A voice of the last list.
#[derive(Clone)]
struct Known {
    server: RealServer,
    voice: ServerVoice,
    /// Set when its server gave it for this list, or in a check after that. The new sentences share one check.
    checked: Arc<OnceCell<()>>,
}

/// What a real speech server answers.
struct Said {
    status: StatusCode,
    retry_after: Option<String>,
    /// The cost in its header, or what is wrong with the header.
    cost: Result<Dollars, String>,
    body: Vec<u8>,
}

/// An answer to a request of the contract.
type Answer = Result<SpeechAnswer, SpeechRefusal>;

/// What `GitBuild` keeps for the speech.
pub struct Speech {
    http: Client,
    /// `speechServers` of the config, in the order of their names.
    servers: Vec<RealServer>,
    /// The folder of the sentences: `<hash>.wav`.
    sounds: PathBuf,
    /// The voices of the last list, in its order. They have the last correct list of each server.
    voices: Mutex<Option<Vec<Known>>>,
    /// Who can ask a speech server now.
    turns: Turns,
    /// The builds that run, by their secret.
    builds: Mutex<HashMap<String, RunId>>,
}

/// Who asks for a sentence.
#[derive(Clone)]
enum Asker {
    Build(RunId),
    /// A person with a narration URL of an organization, by their ids.
    Person {
        org: String,
        person: String,
    },
}

impl Asker {
    /// Its name in the line of `Turns`.
    fn name(&self) -> String {
        match self {
            Self::Build(id) => format!("run {id}"),
            Self::Person { person, .. } => format!("person {person}"),
        }
    }
}

/// A new sentence.
struct New {
    /// The lock of its file: no other request makes it.
    making: Making,
    /// The version of its voice, which its name has.
    version: String,
}

/// What a request finds at the end of its wait.
enum Found {
    /// The sound of the sentence.
    Kept(Vec<u8>),
    /// The sentence has its turn, and gives its answer later.
    New(JoinHandle<Result<Answer, Failure>>),
}

/// What the name of the file of a sentence comes from. An install paid for these files: another name asks for them again.
#[derive(Serialize)]
struct Named<'a> {
    ipa: &'a [WordSounds],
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
    SpeechRefusal { status: status.as_u16(), retry_after: None, why, cost: None }
}

impl Speech {
    pub fn open(
        servers: BTreeMap<String, Url>,
        at_once: NonZeroU32,
        sounds: PathBuf,
    ) -> Result<Self, Failure> {
        Ok(Self {
            http: crate::runner::client().redirect(Policy::none()).timeout(MOST).build()?,
            servers: servers.into_iter().map(|(name, url)| RealServer { name, url }).collect(),
            sounds,
            voices: Mutex::default(),
            turns: Turns::new(at_once),
            builds: Mutex::default(),
        })
    }

    /// A secret for the build `id`, or `None` when the install has no speech server.
    pub fn of_build(&self, id: RunId) -> Result<Option<BuildSecret<'_>>, Failure> {
        if self.servers.is_empty() {
            return Ok(None);
        }
        let secret = random()?;
        locked(&self.builds).insert(secret.clone(), id);
        Ok(Some(BuildSecret { speech: self, secret }))
    }

    /// The voices of aula and those of all the speech servers, in one list. A server with no correct list keeps its voices of the last
    /// list. With no last list, or with a voice of two servers, it is an error: a shorter list would say that a voice is not
    /// there.
    async fn list(&self) -> Answer {
        let wrong = |why: String| {
            let why = format!(
                "{why}. The person who runs the install must correct this, or remove a server from speechServers of its config file"
            );
            refusal(StatusCode::BAD_GATEWAY, why)
        };
        let lists = join_all(self.servers.iter().map(|server| self.voices_of(server))).await;
        let mut known = Vec::<Known>::new();
        for (server, list) in self.servers.iter().zip(lists) {
            let (list, checked) = match list {
                Ok(list) => (list, Some(())),
                Err(why) => {
                    let Some(last) = self.last_of(server) else { return Err(wrong(why)) };
                    eprintln!("aula-cloud warning: {why}. aula-cloud uses its last list");
                    (last, None)
                }
            };
            for mut voice in list {
                voice.voice.provider = Some(server.name.clone());
                let id = &voice.voice.id;
                if let Some(Known { server: other, .. }) =
                    known.iter().find(|one| one.voice.voice.id == *id)
                    && other.name != server.name
                {
                    return Err(wrong(format!(
                        "the speech servers \"{}\" and \"{}\" have the same voice, {id}",
                        other.name, server.name
                    )));
                }
                let checked = Arc::new(OnceCell::new_with(checked));
                known.push(Known { server: server.clone(), voice, checked });
            }
        }
        let voices = own_voices().chain(known.iter().map(|one| one.voice.clone())).collect();
        let list = serde_json::to_vec(&ServerVoices { voices });
        let list = list.map_err(|error| wrong(error.to_string()))?;
        *locked(&self.voices) = Some(known);
        Ok(SpeechAnswer { body: list, cost: None })
    }

    /// The voices of `server` in the last list, or `None` when there is no last list.
    fn last_of(&self, server: &RealServer) -> Option<Vec<ServerVoice>> {
        let voices = locked(&self.voices);
        let of_server = voices.as_ref()?.iter().filter(|one| one.server.name == server.name);
        Some(of_server.map(|one| one.voice.clone()).collect())
    }

    /// The voices of `server`, or why there is no list.
    async fn voices_of(&self, server: &RealServer) -> Result<Vec<ServerVoice>, String> {
        let name = &server.name;
        let Said { status, body, .. } = server.ask(self.http.get(server.url("voices"))).await?;
        if status != StatusCode::OK {
            let text = String::from_utf8_lossy(&body);
            let text = text.trim();
            let text = if text.is_empty() { String::new() } else { format!(": {text}") };
            return Err(format!(
                "the speech server \"{name}\" gives HTTP {}{text}",
                status.as_u16()
            ));
        }
        voices_of_others(&body)
            .map_err(|why| format!("the speech server \"{name}\" gives a wrong list: {why}"))
    }

    /// `voice` in the last list.
    async fn known(&self, voice: &str) -> Result<Known, SpeechRefusal> {
        // The first sentence after a start of the server.
        if locked(&self.voices).is_none() {
            self.list().await?;
        }
        let voices = locked(&self.voices);
        let known = voices.iter().flatten().find(|one| one.voice.voice.id == voice);
        known.cloned().ok_or_else(|| {
            let why = format!("the speech server of aula-cloud does not have the voice {voice}");
            refusal(StatusCode::NOT_FOUND, why)
        })
    }

    /// The server of `voice`, for a new sentence that has `version` in its name. A server that gave no correct list can be
    /// down for a change of its voices. So it gives its list first: the sound of another version must not get this name.
    async fn server_of(&self, voice: &str, version: &str) -> Result<RealServer, SpeechRefusal> {
        // Not the voice from before the wait for the turn: another list can be there now.
        let Known { server, voice: now, checked } = self.known(voice).await?;
        let is_same = |one: &ServerVoice| one.voice.id == voice && one.voice.version == version;
        let changed = || {
            format!(
                "the speech server \"{}\" now has another version of the voice {voice}, or does not have it: run the build or the command again",
                server.name
            )
        };
        let check = checked.get_or_try_init(async || {
            let list = self.voices_of(&server).await?;
            list.iter().any(is_same).then_some(()).ok_or_else(changed)
        });
        let why = if is_same(&now) {
            match timeout(CHECK, check).await {
                Ok(Ok(())) => return Ok(server.clone()),
                Ok(Err(why)) => why,
                Err(_) => format!(
                    "the speech server \"{}\" gives no list in {}",
                    server.name,
                    duration_text(CHECK.as_secs_f64(), 0)
                ),
            }
        } else {
            changed()
        };
        Err(refusal(StatusCode::BAD_GATEWAY, why))
    }

    /// Asks the speech server of the voice for a sentence that has `version` in its name: its sound and its cost.
    async fn speak(
        &self,
        version: &str,
        request: &SpeechRequest,
    ) -> Result<(Vec<u8>, Dollars), SpeechRefusal> {
        let real = self.server_of(&request.voice, version).await?;
        let name = &real.name;
        let wrong = |why: String| refusal(StatusCode::BAD_GATEWAY, why);
        let body = serde_json::to_vec(request).map_err(|error| wrong(error.to_string()))?;
        let asked = self.http.post(real.url("speech")).body(body);
        let said = real.ask(asked.header("content-type", "application/json")).await;
        let Said { status, retry_after, cost, body } = said.map_err(wrong)?;
        if status != StatusCode::OK {
            let why = String::from_utf8_lossy(&body);
            let why =
                format!("{} (the speech server \"{name}\")", why.trim()).trim_start().to_owned();
            let status = status.as_u16();
            return Err(SpeechRefusal { status, retry_after, why, cost: cost.ok() });
        }
        let cost = cost.map_err(|why| {
            wrong(format!("the speech server \"{name}\" gave a sound, but {why}"))
        })?;
        if !(body.starts_with(b"RIFF") && body.get(8..12) == Some(b"WAVE")) {
            let why = format!("the speech server \"{name}\" gave a file that is not a WAV file");
            return Err(SpeechRefusal { cost: Some(cost), ..wrong(why) });
        }
        Ok((body, cost))
    }
}

impl RealServer {
    /// The URL of `path`.
    fn url(&self, path: &str) -> String {
        format!("{}/{path}", self.url.as_str().trim_end_matches('/'))
    }

    /// Its answer to `request`, or why there is none.
    async fn ask(&self, request: RequestBuilder) -> Result<Said, String> {
        let lost = |error: reqwest::Error| {
            let why = causes(&error.without_url());
            format!("the speech server \"{}\" gives no answer: {why}", self.name)
        };
        let answer = request.send().await.map_err(lost)?;
        let status = answer.status();
        let retry_after = answer.headers().get("retry-after");
        let retry_after = retry_after.and_then(|after| Some(after.to_str().ok()?.to_owned()));
        let cost =
            Dollars::of_header(answer.headers().get(SPEECH_COST).map(|cost| cost.as_bytes()));
        let body = answer.bytes().await.map_err(lost)?.into();
        Ok(Said { status, retry_after, cost, body })
    }
}

/// The answer to a request that waits: ask again.
fn later() -> SpeechRefusal {
    let why = "the sentence waits for its turn: ask again".to_owned();
    SpeechRefusal { retry_after: Some("1".to_owned()), ..refusal(StatusCode::ACCEPTED, why) }
}

/// The sound of a sentence by `voice`, the voice of aula of `language`. It is free, so no row counts it.
async fn of_aula(
    server: &GitBuild,
    language: NarrationLanguage,
    SpeechRequest { voice, text, ipa }: &SpeechRequest,
) -> Result<Answer, Failure> {
    let Ok(spoken) = timeout(WAIT, server.own_voices.speech(language, text, ipa)).await else {
        return Ok(Err(later()));
    };
    Ok(match spoken {
        Ok(body) => Ok(SpeechAnswer { body, cost: Some(Dollars::ZERO) }),
        Err(Failed::Refused(error)) => {
            let fix = error.hint.map(|hint| format!(". {hint}")).unwrap_or_default();
            let why = format!("{voice} cannot speak this text: {}{fix}", error.message);
            Err(refusal(StatusCode::UNPROCESSABLE_ENTITY, why))
        }
        Err(Failed::NoModel(why)) => {
            let why = format!("aula-cloud has no model of {voice}: {why}");
            Err(refusal(StatusCode::BAD_GATEWAY, why))
        }
        Err(Failed::Broken(why)) => return Err(why.into()),
        Err(Failed::Stopped) => Err(later()),
    })
}

/// The sound of a sentence. Only a new one asks its speech server, one time: the aula program asks again. Each sentence is
/// spoken and kept, also when the one who asked goes away.
async fn sentence(
    server: Arc<GitBuild>,
    asker: Asker,
    request: SpeechRequest,
) -> Result<Answer, Failure> {
    let SpeechRequest { voice, text, ipa } = &request;
    if let Some(own) = aula_voices::voice(voice) {
        return of_aula(&server, own.language(), &request).await;
    }
    let version = match server.speech.known(voice).await {
        Ok(known) => known.voice.voice.version,
        Err(refusal) => {
            record(&server, &asker, &request, SpeechResult::Failed, Dollars::ZERO).await?;
            return Ok(Err(refusal));
        }
    };
    let named = Named { ipa, text, version: &version, voice };
    let file = kept_file(&server.speech.sounds, &named).with_extension("wav");
    let mut stopping = server.stopping.subscribe();
    let found = tokio::select! {
        found = timeout(WAIT, find(&server, &file, version, &asker, &request)) => match found {
            Ok(found) => found?,
            Err(_) => None,
        },
        _ = stopping.wait_for(|stops| *stops) => None,
    };
    match found {
        // The install paid for it before.
        Some(Found::Kept(body)) => {
            record(&server, &asker, &request, SpeechResult::Cached, Dollars::ZERO).await?;
            Ok(Ok(SpeechAnswer { body, cost: Some(Dollars::ZERO) }))
        }
        Some(Found::New(making)) => making.await?,
        None => Ok(Err(later())),
    }
}

/// The sentence of `file`: its sound, or its own task when it is new, from the time when it has its turn. `None`: the server stops.
async fn find(
    server: &Arc<GitBuild>,
    file: &Path,
    version: String,
    asker: &Asker,
    request: &SpeechRequest,
) -> Result<Option<Found>, Failure> {
    let files: Arc<dyn LockFiles> = Arc::new(Disk::default());
    // The lock comes before the turn: a sentence that is asked for again is one time in the line.
    let making = match claim(&files, file, async || Ok(())).await.map_err(not_kept)? {
        Claim::Here(sound) => return Ok(Some(Found::Kept(sound))),
        Claim::Own(making, ()) => making,
    };
    let new = New { making, version };
    let (starts, started) = oneshot::channel();
    let making = tokio::spawn(make(server.clone(), asker.clone(), request.clone(), new, starts));
    Ok(started.await.is_ok().then_some(Found::New(making)))
}

/// Waits for the turn of the sentence `new`, says it to `starts`, asks its speech server, keeps the sound and writes the row.
async fn make(
    server: Arc<GitBuild>,
    asker: Asker,
    request: SpeechRequest,
    New { making, version }: New,
    starts: oneshot::Sender<()>,
) -> Result<Answer, Failure> {
    let mut stopping = server.stopping.subscribe();
    let asker_name = asker.name();
    let _place = tokio::select! {
        biased;
        // A server that stops starts no sentence.
        _ = stopping.wait_for(|stops| *stops) => return Ok(Err(later())),
        place = server.speech.turns.take(&asker_name) => place,
    };
    // An error says that the one who asked is gone.
    starts.send(()).ok();
    match server.speech.speak(&version, &request).await {
        Ok((sound, cost)) => {
            let kept =
                tokio::task::spawn_blocking(move || keep(making, &sound).map(|()| sound)).await;
            // Before the error of the disk: the speech server took the money.
            record(&server, &asker, &request, SpeechResult::New, cost).await?;
            Ok(Ok(SpeechAnswer { body: kept??, cost: Some(cost) }))
        }
        Err(refused) => {
            let again = [StatusCode::ACCEPTED, StatusCode::TOO_MANY_REQUESTS];
            if !again.iter().any(|status| status.as_u16() == refused.status) {
                let cost = refused.cost.unwrap_or(Dollars::ZERO);
                record(&server, &asker, &request, SpeechResult::Failed, cost).await?;
            }
            Ok(Err(refused))
        }
    }
}

/// Keeps `sound`. The install paid for it, so its bytes are on the disk before the file has its name.
fn keep(making: Making, sound: &[u8]) -> Result<(), Failure> {
    let mut file = making.file().map_err(not_kept)?;
    file.write_all(sound)?;
    file.sync_all()?;
    making.finish().map_err(not_kept)
}

/// The error of the disk in `error`.
fn not_kept(error: cached_dag::NodeError) -> Failure {
    match error {
        cached_dag::NodeError::File(why) => why.into(),
        cached_dag::NodeError::TooLarge(_) | cached_dag::NodeError::Panic(_) => {
            unreachable!("a sentence of a speech server is no node")
        }
    }
}

/// Writes the row of an answer in `speech_calls`.
async fn record(
    server: &GitBuild,
    asker: &Asker,
    SpeechRequest { voice, text, .. }: &SpeechRequest,
    result: SpeechResult,
    cost: Dollars,
) -> Result<(), Failure> {
    // Postgres has no text with this character.
    let [voice, text] = [voice, text].map(|text| text.replace('\0', "\u{fffd}"));
    let cost = i64::try_from(cost.micros())?;
    let result = serde_json::to_value(result)?;
    let row = match asker {
        Asker::Build(id) => sqlx::query!(
            "INSERT INTO speech_calls (org, person, at, run, voice, text, result, cost_microdollars)
             SELECT org, asked_by, now(), runs.id, $2, $3, $4, $5
             FROM runs JOIN tasks ON tasks.id = task JOIN projects ON projects.id = project WHERE runs.id = $1",
            id.key(),
            voice,
            text,
            result.as_str(),
            cost,
        ),
        Asker::Person { org, person } => sqlx::query!(
            "INSERT INTO speech_calls (org, person, at, voice, text, result, cost_microdollars)
             VALUES ($1, $2, now(), $3, $4, $5, $6)",
            org,
            person,
            voice,
            text,
            result.as_str(),
            cost,
        ),
    };
    row.execute(&server.store.database).await?;
    Ok(())
}

/// The answer to the frontend server.
pub async fn of_url(server: Arc<GitBuild>, asked: AskSpeech) -> Result<Answer, Failure> {
    match asked {
        AskSpeech::Voices => Ok(server.speech.list().await),
        AskSpeech::Sentence { org, person, voice, text, ipa } => {
            let request = SpeechRequest { voice, text, ipa };
            sentence(server, Asker::Person { org, person }, request).await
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
        Err(failure) => failed("/narrator/<secret>/speech", &causes(&*failure)),
    }
}
