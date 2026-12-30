//! The two requests of a narration URL (`docs/contracts/speech-server.md`): the voices of the install, for aula on the computer of
//! a member. The token of the path is the access (`grants.rs`), and no log has it. This server checks the limits of the
//! person, and the git + build server gives the answers.

use aula_cloud_contract::{NARRATION_SPEECH, NarrationPath};
use aula_cloud_s2s_contract::{AskSpeech, answered};
use aula_cloud_store::orgs::Org;
use aula_contract::SpeechRequest;
use aula_site::catalog::language_of;
use axum::body::{Body, to_bytes};
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::Response;

use crate::answer::{Down, Failure, text};
use crate::grants::{Speaker, speaker};
use crate::limits::{count_sentence, no_speech};
use crate::pages::WebApp;
use crate::roles::Member;
use crate::server::Server;

/// The seconds until aula asks again when a server does not answer.
const AGAIN: HeaderValue = HeaderValue::from_static("5");

/// The answer when a server does not answer, for example in an update: aula asks again for 2 minutes.
fn later(why: &str) -> Response {
    let mut answer = text(StatusCode::TOO_MANY_REQUESTS, why);
    answer.headers_mut().insert(header::RETRY_AFTER, AGAIN);
    answer
}

/// The member of `org` with `token`, or the answer when it does not work.
async fn member(
    app: &WebApp,
    org: Option<&Org>,
    token: &str,
) -> Result<Result<Member, Response>, Failure> {
    let refused = match speaker(&app.server, org, token).await? {
        Speaker::Member(member) => return Ok(Ok(member)),
        // aula shows the text of this status, and stops.
        Speaker::Refused(why) => text(StatusCode::GONE, why),
        Speaker::Ended => text(
            StatusCode::GONE,
            "This narration URL has ended. Make a new one with make_narration_url.",
        ),
        Speaker::Unknown => text(
            StatusCode::NOT_FOUND,
            "aula-cloud does not know this narration URL. Make a new one with make_narration_url.",
        ),
        Speaker::Unavailable => later(&app.server.try_again().to_string()),
    };
    Ok(Err(refused))
}

/// The answer of the git + build server, with a body of the type `kind`.
async fn asked(server: &Server, kind: &'static str, ask: AskSpeech) -> Result<Response, Failure> {
    match server.git.ask_speech(ask).await {
        Ok(answer) => Ok(answered(kind, answer).map(Body::from)),
        Err(failure) if failure.0.is::<Down>() => {
            failure.told();
            Ok(later("the speech server of aula-cloud does not answer: ask again"))
        }
        Err(failure) => Err(failure),
    }
}

/// `/<org>/speech/<token>/voices`.
pub async fn voices(
    app: WebApp,
    org: Option<Org>,
    _: Request,
    NarrationPath { token, .. }: NarrationPath,
) -> Result<Response, Failure> {
    match member(&app, org.as_ref(), &token).await? {
        Ok(_) => asked(&app.server, "application/json", AskSpeech::Voices).await,
        Err(refused) => Ok(refused),
    }
}

/// `/<org>/speech/<token>/speech`. The body of another type than JSON gets 415.
pub async fn speech(
    app: WebApp,
    org: Option<Org>,
    request: Request,
    NarrationPath { token, .. }: NarrationPath,
) -> Result<Response, Failure> {
    let Member { person, org, .. } = match member(&app, org.as_ref(), &token).await? {
        Ok(member) => member,
        Err(refused) => return Ok(refused),
    };
    let server = &app.server;
    let (parts, body) = request.into_parts();
    let kind = parts.headers.get(header::CONTENT_TYPE).and_then(|kind| kind.to_str().ok());
    let kind = kind.and_then(|kind| kind.split(';').next());
    if !kind.is_some_and(|kind| kind.trim().eq_ignore_ascii_case("application/json")) {
        let why = "the Content-Type of the sentence must be application/json";
        return Ok(text(StatusCode::UNSUPPORTED_MEDIA_TYPE, why));
    }
    let Ok(body) = to_bytes(body, NARRATION_SPEECH.most()).await else {
        return Ok(text(StatusCode::PAYLOAD_TOO_LARGE, "the body is too large for one sentence"));
    };
    let SpeechRequest { voice, text: sentence, ipa } = match serde_json::from_slice(&body) {
        Ok(request) => request,
        Err(error) => return Ok(text(StatusCode::BAD_REQUEST, format_args!("the body: {error}"))),
    };
    let settings = server.store.settings.now();
    // The voices of aula are free.
    if language_of(&voice).is_none()
        && let Some(why) = no_speech(server, &settings, &person).await?
    {
        return Ok(text(StatusCode::PAYMENT_REQUIRED, why));
    }
    if let Err(why) = count_sentence(server, &settings, &person).await? {
        return Ok(text(StatusCode::PAYMENT_REQUIRED, why));
    }
    let (org, person) = (org.id.key().to_owned(), person.id.key().to_owned());
    asked(server, "audio/wav", AskSpeech::Sentence { org, person, voice, text: sentence, ipa })
        .await
}
