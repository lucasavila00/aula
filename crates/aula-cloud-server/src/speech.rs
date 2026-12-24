//! The voices of the videos of a build (`docs/contracts/voices.md`). The program `aula narrate` speaks a voice
//! of aula itself, and asks the server of the settings (<https://github.com/lucasavila00/phonon-native-en>) to
//! speak a voice of Phonon.

use std::collections::BTreeMap;
use std::future::IntoFuture as _;
use std::io::{self, BufReader};
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::Arc;

use aula_cloud_build::{Failure, Site};
use aula_contract::{BuildBuilt, Finding, MissingSpeech, PrebuiltVideo, SpeechClock};
use aula_site::catalog;
use axum::Router;
use axum::body::Bytes;
use axum::extract::{RawQuery, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use axum::routing::post;
use tokio::net::TcpListener;

use crate::answer::text;
use crate::files::Files;
use crate::making::{speech_file, stopped};
use crate::server::Server;
use crate::session::parameter;
use crate::settings::Settings;
use crate::starts::AllTimes;

/// Why the install does not make the audio of a build: a voice of a video is not one that it makes. `language`
/// is that of the install.
pub fn check(metadata: &BuildBuilt, language: &str) -> Result<(), String> {
    for video in &metadata.videos {
        let (id, narrator) = (&video.id, &video.narrator);
        if !video.prebuilt_voices.contains(narrator) {
            return Err(format!("the prebuilt voices of {id} must include the initial narrator"));
        }
        if let Some(error) = catalog::not_on_cloud(id, &video.prebuilt_voices, language) {
            // As the check of `aula build` gives it.
            let (message, fix) = (error.message, error.hint);
            let finding = Finding { video: None, chapter_number: None, message, fix, rule: None };
            return Err(finding.to_string());
        }
    }
    Ok(())
}

/// The voices of each video of a build, with the file of the times of each voice. It keeps these files with the speech,
/// which the store has. It blocks its thread.
pub fn picks(
    files: &Files,
    metadata: &BuildBuilt,
    times: &AllTimes,
) -> io::Result<BTreeMap<String, PrebuiltVideo>> {
    let videos = metadata.videos.iter().map(|video| {
        let mut names = BTreeMap::new();
        for (voice, times) in times.get(&video.id).into_iter().flatten() {
            let (name, text) = times.file();
            files.write(&speech_file(&name), text.as_bytes())?;
            names.insert(voice.clone(), name);
        }
        let voices = PrebuiltVideo {
            narrator: video.narrator.clone(),
            prebuilt_voices: video.prebuilt_voices.clone(),
            times: names,
        };
        Ok((video.id.clone(), voices))
    });
    videos.collect()
}

/// The times of the speech of a build, whose speech is in the store. It blocks its thread.
pub fn times(files: &Files, metadata: &BuildBuilt) -> io::Result<AllTimes> {
    let clock = |hash: &str| {
        let read = files.read(&speech_file(hash)).and_then(|file| {
            SpeechClock::read(&mut BufReader::new(file.ok_or(io::ErrorKind::NotFound)?))
        });
        read.map_err(|error| format!("the speech {hash} is wrong: {error}"))
    };
    metadata.times(clock).map_err(io::Error::other)
}

/// The speech of the sentence `text` in the voice `voice`, as a WAV file, or why there is none.
/// The server of the settings makes it.
async fn speak(
    settings: &Settings,
    http: &reqwest::Client,
    voice: &str,
    text: Bytes,
) -> Result<Bytes, String> {
    let lost = |error: reqwest::Error| {
        format!("the speech server gave no answer: {}", aula_cloud_build::causes(&error))
    };
    let mut url = settings.speech.join("speech").map_err(|error| error.to_string())?;
    url.query_pairs_mut().append_pair("voice", voice);
    let answer = http.post(url).body(text).send().await.map_err(lost)?;
    let status = answer.status();
    let body = answer.bytes().await.map_err(lost)?;
    if status.is_success() {
        return Ok(body);
    }
    let why = String::from_utf8_lossy(&body);
    Err(format!("the speech server gave {}: {}", status.as_u16(), why.trim()))
}

/// Makes the speech `missing` of `site`: the folder that has it. `aula narrate` asks for each
/// sentence at a port of this machine, which is open only while it runs.
pub async fn narrate(
    server: &Arc<Server>,
    site: &Site,
    missing: &[MissingSpeech],
) -> Result<PathBuf, Failure> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let url = format!("http://{}", listener.local_addr()?).parse().map_err(stopped)?;
    let router = Router::new().route("/speech", post(sentence)).with_state(server.clone());
    tokio::select! {
        report = aula_cloud_build::narrate(&server.install, site, missing, &url) => report.result,
        ended = axum::serve(listener, router).into_future() => {
            Err(stopped(format!("the speech service ended: {ended:?}")))
        }
    }
}

/// `POST /speech?voice=<id>` of `aula narrate`, with one sentence.
async fn sentence(
    State(server): State<Arc<Server>>,
    RawQuery(query): RawQuery,
    sentence: Bytes,
) -> Response {
    let voice = parameter(query.as_deref(), "voice").unwrap_or_default();
    match speak(&server.settings, &server.http, &voice, sentence).await {
        Ok(wav) => {
            ([(header::CONTENT_TYPE, HeaderValue::from_static("audio/wav"))], wav).into_response()
        }
        Err(why) => text(StatusCode::BAD_GATEWAY, why),
    }
}
