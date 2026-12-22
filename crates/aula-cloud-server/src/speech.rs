//! The cloud voices (`docs/contracts/cloud-narrators.md`): which ones the install offers, and who speaks
//! them. A cloud voice of Phonon is the voice `phonon/<name>` of aula with the id
//! `cloud-phonon/<name>`: the server of the settings (`crates/phonon-native`) speaks it.

use std::collections::BTreeMap;
use std::future::IntoFuture as _;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::Arc;

use aula_cloud_build::{Failure, Metadata, MissingCue, Site};
use aula_site::catalog;
use axum::Router;
use axum::body::Bytes;
use axum::extract::{RawQuery, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use axum::routing::post;
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;

use crate::answer::text;
use crate::making::stopped;
use crate::results::NarratorPick;
use crate::server::Server;
use crate::session::parameter;
use crate::settings::{Provider, Settings};

/// The start of the id of each cloud voice. The rest is the id of the voice at its provider.
const CLOUD: &str = "cloud-";

/// A voice, as people read it.
#[derive(Serialize, Deserialize)]
pub struct VoiceName {
    pub id: String,
    pub name: String,
    pub description: String,
}

/// The cloud voices that the install offers: those of its provider that speak its language.
pub fn voices(settings: &Settings) -> Vec<VoiceName> {
    let Provider::PhononNative = settings.narration.provider;
    let voices = catalog::voices().iter().filter(|voice| {
        voice.provider == catalog::Provider::Phonon && voice.speaks(settings.language.language)
    });
    voices
        .map(|voice| VoiceName {
            id: format!("{CLOUD}{}", voice.id),
            name: voice.name.to_owned(),
            // The license of some voices wants a notice.
            description: [Some(voice.description), voice.notice()]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" "),
        })
        .collect()
}

/// The voices of each video of a build, or why the install does not make their audio.
pub fn picks(
    settings: &Settings,
    metadata: &Metadata,
) -> Result<BTreeMap<String, NarratorPick>, String> {
    let offered: Vec<_> = voices(settings).into_iter().map(|voice| voice.id).collect();
    let language = settings.language.tag;
    if metadata.cues.iter().any(|cue| !cue.key.language.eq_ignore_ascii_case(language)) {
        return Err(format!(
            "aula.json has another language: this install builds repositories in {language}"
        ));
    }
    let mut picks = BTreeMap::new();
    for video in &metadata.videos {
        let (id, narrator) = (&video.id, &video.narrator);
        if !narrator.starts_with(CLOUD) {
            return Err(format!(
                "the video {id} starts with the local voice {narrator}: choose a cloud voice as the initial narrator"
            ));
        }
        if !video.pre_narrators.contains(narrator) {
            return Err(format!("the pre-narrators of {id} must include the initial narrator"));
        }
        for voice in &video.pre_narrators {
            if !voice.starts_with(CLOUD) {
                return Err(format!(
                    "the video {id} pre-narrates the local voice {voice}: a local voice narrates live in the full player. Remove it from preNarrators."
                ));
            }
            if !offered.contains(voice) {
                return Err(format!(
                    "the video {id} asks for the narrator {voice}: choose a voice from voices. This install offers {}",
                    offered.join(", ")
                ));
            }
        }
        let pick =
            NarratorPick { narrator: narrator.clone(), pre_narrators: video.pre_narrators.clone() };
        picks.insert(id.clone(), pick);
    }
    Ok(picks)
}

/// The voices that have audio in a build.
pub fn prepared(settings: &Settings, picks: &BTreeMap<String, NarratorPick>) -> Vec<VoiceName> {
    let used = |id: &String| picks.values().any(|pick| pick.pre_narrators.contains(id));
    voices(settings).into_iter().filter(|voice| used(&voice.id)).collect()
}

/// The speech of the sentence `text` in the cloud voice `voice`, as a WAV file, or why there is none.
/// The server of the settings makes it.
async fn speak(
    settings: &Settings,
    http: &reqwest::Client,
    voice: &str,
    text: Bytes,
) -> Result<Bytes, String> {
    let Provider::PhononNative = settings.narration.provider;
    let lost = |error: reqwest::Error| format!("the speech server gave no answer: {error}");
    let mut url = settings.narration.url.join("speech").map_err(|error| error.to_string())?;
    url.query_pairs_mut()
        .append_pair("voice", voice.strip_prefix(CLOUD).unwrap_or(voice))
        .append_pair("language", settings.language.tag);
    let answer = http.post(url).body(text).send().await.map_err(lost)?;
    let status = answer.status();
    let body = answer.bytes().await.map_err(lost)?;
    if status.is_success() {
        return Ok(body);
    }
    let why = String::from_utf8_lossy(&body);
    Err(format!("the speech server gave {}: {}", status.as_u16(), why.trim()))
}

/// Makes the audio of the cues `missing` of `site`: the folder that has it. `aula narrate` asks for each
/// sentence at a port of this machine, which is open only while it runs.
pub async fn narrate(
    server: &Arc<Server>,
    site: &Site,
    missing: &[MissingCue],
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
