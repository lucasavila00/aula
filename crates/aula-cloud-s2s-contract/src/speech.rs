//! The call for the voices and the speech of the speech servers of the install.

use http::{HeaderValue, Response, StatusCode, header};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The path of the call `AskSpeech`.
pub const ASK_SPEECH: &str = "/ask-speech";

/// A request of `docs/contracts/speech-server.md`. The git + build server answers it.
#[derive(Serialize, Deserialize, TS)]
pub enum AskSpeech {
    /// The JSON of the list of the voices.
    Voices,
    /// The WAV file of a sentence.
    Sentence {
        /// The id of the narration URL that asks: a new sentence adds to the numbers of its row.
        narration_url: i64,
        /// The id of the voice.
        voice: String,
        /// The sentence.
        text: String,
    },
}

/// An answer that is not `200`.
#[derive(Serialize, Deserialize, TS)]
pub struct SpeechRefusal {
    /// The status of the speech server for a sentence, `502` when it gives no answer or when there is no list of the voices, or `202` when the sentence waits for its turn.
    pub status: u16,
    /// Its header `Retry-After`.
    pub retry_after: Option<String>,
    /// Its text.
    pub why: String,
}

/// The HTTP answer of the contract of the speech server, with a body of the type `kind`.
pub fn answered(kind: &'static str, answer: Result<Vec<u8>, SpeechRefusal>) -> Response<Vec<u8>> {
    let (status, retry_after, kind, body) = match answer {
        Ok(body) => (StatusCode::OK, None, kind, body),
        Err(SpeechRefusal { status, retry_after, why }) => (
            StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY),
            retry_after.and_then(|after| HeaderValue::from_str(&after).ok()),
            "text/plain; charset=utf-8",
            why.into_bytes(),
        ),
    };
    let mut answer = Response::new(body);
    *answer.status_mut() = status;
    let headers = answer.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    if let Some(after) = retry_after {
        headers.insert(header::RETRY_AFTER, after);
    }
    answer
}
