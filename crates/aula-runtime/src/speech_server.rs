//! The speech server of an aula-cloud install (docs/contracts/speech-server.md): all that the program knows of it is in this
//! file. It speaks each voice that is not one of aula. Only native code asks it, with a client of its own: the code of a
//! project gets no address and no answer.

use std::sync::Arc;
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};

use aula_contract::{ServerVoice, SpeechRequest};
use aula_diagnostic::Diagnostic;
use aula_site::catalog::server_voices;
use rustls::RootCertStore;
use url::Url;

use crate::MayFetch;
use crate::chapters::Failed;
use crate::host::Failure;
use crate::hosted::wait;
use crate::limits::{LOOK, Own};
use crate::network::{Client, Request, Response};
use crate::outside::First;
use crate::run::State;

/// How many sentences it speaks at the same time for a build.
pub const AT_ONCE: usize = 8;
/// The most time that a sentence waits for a server that says "try again later", and the seconds between two tries when it
/// does not give them.
const BUSY: Duration = Duration::from_secs(120);
const PAUSE: u64 = 5;
/// The code of an error that a person who runs the install can fix, and not the author of the project.
pub const BROKEN: &str = "speech-server";
/// The code of the error of a sentence that the server refuses.
const REFUSED: &str = "sentence-refused";

pub struct SpeechServer {
    url: String,
    client: Client,
    first: First,
    own: Own,
}

fn broken(message: String) -> Diagnostic {
    Diagnostic::error(message)
        .code(BROKEN)
        .hint("correct the speech server of the install, then build again")
}

fn ended() -> Failed {
    Failed::Isolate("the run ended".to_owned())
}

/// The text of an answer that is an error, after its status.
fn why(body: &[u8]) -> String {
    let why = String::from_utf8_lossy(body);
    let why = why.trim();
    if why.is_empty() { String::new() } else { format!(": {why}") }
}

impl SpeechServer {
    /// The server at `url`, for the run of `first`.
    pub fn new(url: &str, first: First, own: Own) -> Result<Self, Failed> {
        let url = url.trim_end_matches('/').to_owned();
        let origin = Url::parse(&url)
            .map_err(|why| broken(format!("the URL {url} of the speech server: {why}")))?
            .origin();
        // A redirect does not leave the server.
        let may_fetch: MayFetch = Arc::new(move |to| match Url::parse(to) {
            Ok(to) if to.origin() == origin => Ok(()),
            _ => Err("the speech server sends the request to another server".to_owned()),
        });
        // The client trusts the certificates of Mozilla, as for the CDN. The empty store is for more of them.
        let client = Client::new(may_fetch, RootCertStore::empty(), vec![])?;
        Ok(Self { url, client, first, own })
    }

    /// The answer to a request for `path`, with the JSON `body` if there is one. `what` starts the text of an error.
    fn asked(&self, path: &str, body: Option<Vec<u8>>, what: &str) -> Result<Response, Failed> {
        let json = ("Content-Type".to_owned(), "application/json".to_owned());
        let request = Request {
            url: format!("{}/{path}", self.url),
            method: if body.is_some() { "POST" } else { "GET" }.to_owned(),
            headers: body.iter().map(|_| json.clone()).collect(),
            body,
        };
        let (send, got) = channel();
        let client = self.client.clone();
        let begun = self.first.ask(move |scope| {
            let answer = async move |_| client.fetch(request).await;
            State::of(scope).outside.spawn(answer, move |answer| {
                let _ = send.send(answer);
            })
        });
        begun.ok_or_else(ended)??;
        let answer = wait(&got, || self.own.ended()).ok_or_else(ended)?;
        let failed = |failure: Failure| broken(format!("{what}: {}", failure.message));
        Ok(answer.map_err(failed)?)
    }

    /// The voices that it speaks.
    pub fn voices(&self) -> Result<Vec<ServerVoice>, Failed> {
        let what = "the speech server gave no list of its voices";
        let Response { status, body, .. } = self.asked("voices", None, what)?;
        if status != 200 {
            return Err(broken(format!("{what}: HTTP {status}{}", why(&body))).into());
        }
        let wrong = |why| broken(format!("the list of the speech server is wrong: {why}"));
        Ok(server_voices(&body).map_err(wrong)?)
    }

    /// The sound of `text` by `voice`: a WAV file. It asks again only after a 429: after another failure, the provider of the
    /// voice can already have taken the money.
    pub fn sound(&self, voice: &str, text: &str) -> Result<Vec<u8>, Failed> {
        let request = SpeechRequest { voice: voice.to_owned(), text: text.to_owned() };
        let request = serde_json::to_vec(&request).map_err(|why| broken(why.to_string()))?;
        let what = format!("the speech of \"{text}\" failed");
        let start = Instant::now();
        loop {
            let answer = self.asked("speech", Some(request.clone()), &what)?;
            let Response { status, retry_after, body } = answer;
            let pause = Duration::from_secs(retry_after.unwrap_or(PAUSE).max(1));
            match status {
                200 => return Ok(body),
                429 if start.elapsed().saturating_add(pause) <= BUSY => self.sleep(pause)?,
                422 => {
                    let why = why(&body);
                    let message = format!("the speech server refuses the sentence \"{text}\"{why}");
                    let refused = Diagnostic::error(message).code(REFUSED);
                    return Err(refused
                        .hint("change the sentence, or give the video another voice")
                        .into());
                }
                _ => return Err(broken(format!("{what}: HTTP {status}{}", why(&body))).into()),
            }
        }
    }

    /// Waits for `pause`, or until the run ends.
    fn sleep(&self, pause: Duration) -> Result<(), Failed> {
        let start = Instant::now();
        while let Some(left) = pause.checked_sub(start.elapsed()) {
            if self.own.ended() {
                return Err(ended());
            }
            thread::sleep(left.min(LOOK));
        }
        Ok(())
    }
}
