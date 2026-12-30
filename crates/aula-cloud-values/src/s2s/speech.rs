//! The call for the voices and the speech of the speech servers of the install.

use aula_contract::{Dollars, SPEECH_COST, WordSounds};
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
        /// The id of the organization of the narration URL.
        org: String,
        /// The id of the person of the narration URL: the sentence counts for them.
        person: String,
        /// The id of the voice.
        voice: String,
        /// The sentence.
        text: String,
        /// The words of `text` that must have exact sounds.
        ipa: Vec<WordSounds>,
    },
}

/// An answer with the status `200`.
pub struct SpeechAnswer {
    /// The JSON of the list, or the WAV file.
    pub body: Vec<u8>,
    /// What a sentence cost now: its header `SPEECH_COST`. A list of voices has none.
    pub cost: Option<Dollars>,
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
    /// What the speech server took for the answer, when it says it.
    pub cost: Option<Dollars>,
}

/// The HTTP answer of the contract of the speech server, with a body of the type `kind`.
pub fn answered(
    kind: &'static str,
    answer: Result<SpeechAnswer, SpeechRefusal>,
) -> Response<Vec<u8>> {
    let (status, retry_after, cost, kind, body) = match answer {
        Ok(SpeechAnswer { body, cost }) => (StatusCode::OK, None, cost, kind, body),
        Err(SpeechRefusal { status, retry_after, why, cost }) => (
            StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY),
            retry_after.and_then(|after| HeaderValue::from_str(&after).ok()),
            cost,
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
    if let Some(cost) = cost.and_then(|cost| HeaderValue::from_str(&cost.to_string()).ok()) {
        headers.insert(SPEECH_COST, cost);
    }
    answer
}
