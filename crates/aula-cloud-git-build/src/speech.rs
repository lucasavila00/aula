//! The voices of the videos of a build (`docs/contracts/voices.md`). The program `aula narrate` speaks a voice
//! of aula itself, and asks the server of the settings (<https://github.com/lucasavila00/phonon-native-en>) to
//! speak a voice of Phonon.

use std::future::IntoFuture as _;
use std::net::Ipv4Addr;
use std::sync::Arc;

use aula_cloud_build::{Failure, Say, Site, Work};
use aula_contract::{BuildBuilt, Finding, MissingSpeech, NarrationLanguage};
use aula_diagnostic::causes;
use aula_site::catalog;
use axum::Router;
use axum::body::Bytes;
use axum::extract::{RawQuery, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use axum::routing::post;
use tokio::net::TcpListener;
use url::form_urlencoded;

use crate::GitBuild;
use crate::settings::Settings;

/// Why the install does not make the audio of a build: a voice of a video is not one that it makes. `language`
/// is that of the install.
pub fn check(metadata: &BuildBuilt, language: NarrationLanguage) -> Result<(), Finding> {
    for video in &metadata.videos {
        let (id, narrator) = (&video.id, &video.narrator);
        if !video.prebuilt_voices.contains(narrator) {
            let message = "the prebuilt voices must include the initial narrator";
            return Err(Finding { video: Some(id.clone()), ..Finding::text(message) });
        }
        if let Some(error) = catalog::not_on_cloud(id, &video.prebuilt_voices, language) {
            // As the check of `aula build` gives it.
            let (fix, rule) = (error.hint, error.code);
            return Err(Finding { fix, rule, ..Finding::text(error.message) });
        }
    }
    Ok(())
}

/// The speech of the sentence `text` in the voice `voice`, as a WAV file, or why there is none.
/// The server of the settings makes it.
async fn speak(
    settings: &Settings,
    http: &reqwest::Client,
    voice: &str,
    text: Bytes,
) -> Result<Bytes, String> {
    let lost =
        |error: reqwest::Error| format!("the speech server gave no answer: {}", causes(&error));
    let mut url = settings.speech_server_url.join("speech").map_err(|error| error.to_string())?;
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

/// Makes the speech `missing` of `site` in the empty folder `folder`. `aula narrate` asks for each
/// sentence at a port of this machine, which is open only while it runs. When `stop` ends, it asks for no other one.
pub async fn narrate(
    server: &Arc<GitBuild>,
    site: &Site,
    missing: &[MissingSpeech],
    folder: &Work,
    stop: impl Future<Output = ()>,
    say: Say<'_>,
) -> Result<(), Failure> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let url = format!("http://{}", listener.local_addr()?).parse().map_err(Failure::stopped)?;
    let router = Router::new().route("/speech", post(sentence)).with_state(server.clone());
    tokio::select! {
        report = aula_cloud_build::narrate(&server.install, site, missing, &url, folder, stop, say) => report.result,
        ended = axum::serve(listener, router).into_future() => {
            Err(Failure::stopped(format!("the speech service ended: {ended:?}")))
        }
    }
}

/// `POST /speech?voice=<id>` of `aula narrate`, with one sentence.
async fn sentence(
    State(server): State<Arc<GitBuild>>,
    RawQuery(query): RawQuery,
    sentence: Bytes,
) -> Response {
    let query = query.unwrap_or_default();
    let voice = form_urlencoded::parse(query.as_bytes()).find(|(name, _)| name == "voice");
    let voice = voice.map(|(_, voice)| voice).unwrap_or_default();
    match speak(&server.settings, &server.http, &voice, sentence).await {
        Ok(wav) => {
            ([(header::CONTENT_TYPE, HeaderValue::from_static("audio/wav"))], wav).into_response()
        }
        Err(why) => (StatusCode::BAD_GATEWAY, why).into_response(),
    }
}
