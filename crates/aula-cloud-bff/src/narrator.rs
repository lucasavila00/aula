//! The two requests of a narration URL (`docs/contracts/speech-server.md`): the voices of the install, for a person with no
//! sign-in. The secret of the path is the access, and no log has it. The git + build server gives the answers.

use aula_cloud_contract::{NARRATION_SPEECH, NarrationPath};
use aula_cloud_s2s_contract::{AskSpeech, answered};
use aula_contract::SpeechRequest;
use aula_site::catalog::language_of;
use axum::body::{Body, to_bytes};
use axum::extract::Request;
use axum::http::{StatusCode, header};
use axum::response::Response;

use crate::answer::{Failure, text};
use crate::limits::no_speech;
use crate::pages::WebApp;
use crate::server::Server;
use crate::session::id_of;
use aula_cloud_store::orgs::Org;
use aula_cloud_store::people::PersonId;

/// A narration URL that works.
struct Used {
    id: i64,
    /// The person who made it: its speech counts for them.
    made_by: PersonId,
}

impl Server {
    /// The narration URL of `org` with `secret`, or the answer when it does not work. It writes the time of the use.
    async fn use_narration_url(
        &self,
        org: Option<&Org>,
        secret: &str,
    ) -> Result<Result<Used, Response>, Failure> {
        let hash = id_of(secret);
        let Some(org) = org else { return Ok(Err(unknown())) };
        let used = sqlx::query_as!(
            Used,
            r#"UPDATE narration_urls SET used_at = now()
               WHERE secret_hash = $1 AND org = $2 AND expired_at IS NULL AND expires_at > now()
               RETURNING id, made_by AS "made_by: PersonId""#,
            hash,
            org.id.key(),
        );
        if let Some(used) = used.fetch_optional(&self.store.database).await? {
            return Ok(Ok(used));
        }
        let expired = sqlx::query_scalar!(
            r#"SELECT COALESCE(expired_at, expires_at) AS "expired!" FROM narration_urls
               WHERE secret_hash = $1 AND org = $2"#,
            hash,
            org.id.key(),
        );
        let expired = expired.fetch_optional(&self.store.database).await?;
        Ok(Err(match expired {
            Some(at) => text(
                StatusCode::GONE,
                format_args!(
                    "This narration URL expired on {}. Ask an admin of the install for a new one.",
                    at.format("%-d %B")
                ),
            ),
            None => unknown(),
        }))
    }
}

fn unknown() -> Response {
    let why = "aula-cloud does not know this narration URL. Copy it again, or ask an admin of the install for a new one.";
    text(StatusCode::NOT_FOUND, why)
}

/// `/<org>/speech/<secret>/voices`.
pub async fn voices(
    WebApp { server, .. }: WebApp,
    org: Option<Org>,
    _: Request,
    NarrationPath { secret, .. }: NarrationPath,
) -> Result<Response, Failure> {
    if let Err(refused) = server.use_narration_url(org.as_ref(), &secret).await? {
        return Ok(refused);
    }
    let answer = server.git.ask_speech(AskSpeech::Voices).await?;
    Ok(answered("application/json", answer).map(Body::from))
}

/// `/<org>/speech/<secret>/speech`. The body of another type than JSON gets 415.
pub async fn speech(
    WebApp { server, .. }: WebApp,
    org: Option<Org>,
    request: Request,
    NarrationPath { secret, .. }: NarrationPath,
) -> Result<Response, Failure> {
    let Used { id: narration_url, made_by } =
        match server.use_narration_url(org.as_ref(), &secret).await? {
            Ok(used) => used,
            Err(refused) => return Ok(refused),
        };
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
    let SpeechRequest { voice, text: sentence } = match serde_json::from_slice(&body) {
        Ok(request) => request,
        Err(error) => return Ok(text(StatusCode::BAD_REQUEST, format_args!("the body: {error}"))),
    };
    if language_of(&voice).is_none()
        && let Some(why) =
            no_speech(&server, &made_by, "The person who made this narration URL").await?
    {
        return Ok(text(StatusCode::PAYMENT_REQUIRED, why));
    }
    let ask = AskSpeech::Sentence { narration_url, voice, text: sentence };
    Ok(answered("audio/wav", server.git.ask_speech(ask).await?).map(Body::from))
}
