//! The voices of the videos of a build (`docs/contracts/voices.md`). The program `aula narrate` speaks a voice
//! of aula itself, and asks the speech server of the settings for the sound of each sentence of another voice
//! (`docs/contracts/speech-server.md`).

use std::future::IntoFuture as _;
use std::net::Ipv4Addr;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use aula_cloud_build::{Failure, Say, Site, State as Ended, Work};
use aula_cloud_store::speech_server;
use aula_contract::{BuildBuilt, Finding, MissingSpeech, ServerVoice};
use aula_diagnostic::causes;
use aula_site::catalog;
use axum::Router;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::header::{CONTENT_TYPE, RETRY_AFTER};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse as _, Response};
use axum::routing::post;
use tokio::net::TcpListener;

use crate::GitBuild;

/// The voices of the speech server, for a build with one of them. They are none for a build with only voices of aula, which
/// needs no speech server.
///
/// # Errors
///
/// The speech server gives no list, or a voice of a video is not one that the install makes.
pub async fn voices(server: &GitBuild, metadata: &BuildBuilt) -> Result<Vec<ServerVoice>, Failure> {
    let ids = metadata.videos.iter().flat_map(|video| &video.prebuilt_voices);
    let url = server.settings.speech_server_url.as_ref();
    let voices = if catalog::needs_speech_server(ids) {
        speech_server::voices(&server.http, url).await.map_err(Failure::stopped)?
    } else {
        Vec::new()
    };
    let made = catalog::cloud_voices(server.settings.video_language, voices.clone());
    check(metadata, &made).map_err(|error| Failure::check(vec![error]))?;
    Ok(voices)
}

/// Why the install does not make the audio of a build: a voice of a video is not one of `voices`, those that it makes.
fn check(metadata: &BuildBuilt, voices: &[ServerVoice]) -> Result<(), Finding> {
    for video in &metadata.videos {
        let (id, narrator) = (&video.id, &video.narrator);
        if !video.prebuilt_voices.contains(narrator) {
            let message = "the prebuilt voices must include the initial narrator";
            return Err(Finding { video: Some(id.clone()), ..Finding::text(message) });
        }
        if let Some(error) = catalog::not_on_cloud(id, &video.prebuilt_voices, voices) {
            return Err(error.into());
        }
    }
    Ok(())
}

/// What answers the program `aula narrate`.
struct Speech {
    server: Arc<GitBuild>,
    /// Whether the speech server refused a sentence.
    refused: AtomicBool,
}

/// Makes the speech `missing` of `site` in the empty folder `folder`. `aula narrate` asks for each
/// sentence at a port of this machine, which is open only while it runs. When `stop` ends, it asks for no other one.
///
/// # Errors
///
/// The program fails. Only a sentence that the speech server refuses is an error of the project.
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
    let speech = Arc::new(Speech { server: server.clone(), refused: AtomicBool::new(false) });
    let router = Router::new().route("/speech", post(sentence)).with_state(speech.clone());
    let made = tokio::select! {
        report = aula_cloud_build::narrate(&server.install, site, missing, &url, folder, stop, say) => report.result,
        ended = axum::serve(listener, router).into_future() => {
            Err(Failure::stopped(format!("the port of the speech ended: {ended:?}")))
        }
    };
    let state = if speech.refused.load(Ordering::Relaxed) { Ended::Failed } else { Ended::Stopped };
    made.map_err(|failure| Failure { state, ..failure })
}

/// `POST /speech` of `aula narrate`: the answer of the speech server of the settings.
async fn sentence(State(speech): State<Arc<Speech>>, headers: HeaderMap, body: Bytes) -> Response {
    let Some(url) = &speech.server.settings.speech_server_url else {
        return (StatusCode::BAD_GATEWAY, "the install has no speech server").into_response();
    };
    let mut asked = speech.server.http.post(speech_server::url(url, "speech")).body(body);
    if let Some(kind) = headers.get(CONTENT_TYPE) {
        asked = asked.header(CONTENT_TYPE, kind);
    }
    let answer = async {
        let answer = asked.send().await?;
        let (status, headers) = (answer.status(), answer.headers().clone());
        Ok::<_, reqwest::Error>((status, headers, answer.bytes().await?))
    };
    let (status, headers, body) = match answer.await {
        Ok(answer) => answer,
        Err(error) => {
            let why = format!("the speech server gave no answer: {}", causes(&error));
            return (StatusCode::BAD_GATEWAY, why).into_response();
        }
    };
    speech.refused.fetch_or(status == StatusCode::UNPROCESSABLE_ENTITY, Ordering::Relaxed);
    let kept = [CONTENT_TYPE, RETRY_AFTER];
    let kept = kept.into_iter().filter_map(|name| Some((name.clone(), headers.get(name)?.clone())));
    (status, kept.collect::<HeaderMap>(), body).into_response()
}
