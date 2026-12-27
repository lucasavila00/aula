//! The speech server of `--speech-server` (docs/contracts/speech-server.md): all that the program knows of it is in this
//! file. It speaks each voice that is not one of aula. Only native code asks it, with a client of its own: the code of a
//! project gets no address and no answer. The path of its URL can be a secret, so no text has it.

use std::sync::Arc;
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};

use aula_contract::{ServerVoice, SpeechRequest};
use aula_diagnostic::Diagnostic;
use aula_site::catalog::server_voices;
use url::{Position, Url};

use crate::MayFetch;
use crate::chapters::Failed;
use crate::host::Failure;
use crate::hosted::wait;
use crate::limits::{LOOK, Own};
use crate::network::{Client, Request, Response};
use crate::outside::First;
use crate::run::State;

/// The most time that a sentence waits after the answers "too many requests", and the seconds between two tries when the
/// server does not give them.
const BUSY: Duration = Duration::from_secs(120);
const PAUSE: u64 = 5;
/// The code of an error that the person who runs the server can fix, and not the author of the project.
pub const BROKEN: &str = "speech-server";
/// The code of the error of a sentence that the server refuses.
const REFUSED: &str = "sentence-refused";

pub struct SpeechServer {
    /// It ends with no `/`.
    url: String,
    /// The part of `url` that can be a secret: its path.
    secret: String,
    client: Client,
    first: First,
    own: Own,
}

fn broken(message: String) -> Diagnostic {
    Diagnostic::error(message).code(BROKEN).hint(
        "correct the speech server, or ask the person who runs it, then run the command again",
    )
}

/// The error of a URL that does not work any more, or that the server does not know. It can be a URL for one person.
fn gone(message: String) -> Diagnostic {
    broken(message).hint("ask for a new URL, then run the command again")
}

fn ended() -> Failed {
    Failed::Isolate("the run ended".to_owned())
}

impl SpeechServer {
    /// The server at `url`, for the run of `first`.
    pub fn new(url: &str, first: First, own: Own) -> Result<Self, Failed> {
        let wrong = || {
            Diagnostic::error("--speech-server is not a URL")
                .code(BROKEN)
                .hint("give the whole URL of the speech server, with http:// or https://")
        };
        let url = Url::parse(url).ok().filter(|url| ["http", "https"].contains(&url.scheme()));
        let url = url.ok_or_else(wrong)?;
        let origin = url.origin();
        let secret = url[Position::BeforePath..].trim_end_matches('/').to_owned();
        let url = url.as_str().trim_end_matches('/').to_owned();
        // A redirect does not leave the server.
        let may_fetch: MayFetch = Arc::new(move |to| match Url::parse(to) {
            Ok(to) if to.origin() == origin => Ok(()),
            _ => Err("the speech server sends the request to another server".to_owned()),
        });
        // The certificates and the proxies of the downloads.
        let client = first.ask(move |scope| {
            let State { host, files, outside, .. } = State::of(scope);
            outside.client(&mut **host, &**files)?.only(may_fetch)
        });
        let client = client.ok_or_else(ended)??;
        Ok(Self { url, secret, client, first, own })
    }

    /// `text` with no secret: an error of the network and a page of a server can have the URL.
    fn clean(&self, text: &str) -> String {
        if self.secret.is_empty() { text.to_owned() } else { text.replace(&self.secret, "/…") }
    }

    /// The text of an answer that is an error, after its status.
    fn why(&self, body: &[u8]) -> String {
        let why = self.clean(String::from_utf8_lossy(body).trim());
        if why.is_empty() { String::new() } else { format!(": {why}") }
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
        let failed = |failure: Failure| broken(format!("{what}: {}", self.clean(&failure.message)));
        Ok(answer.map_err(failed)?)
    }

    /// The voices that it speaks.
    pub fn voices(&self) -> Result<Vec<ServerVoice>, Failed> {
        let what = "the speech server gave no list of its voices";
        let Response { status, body, .. } = self.asked("voices", None, what)?;
        if status != 200 {
            let message = format!("{what}: HTTP {status}{}", self.why(&body));
            let error = if [404, 410].contains(&status) { gone(message) } else { broken(message) };
            return Err(error.into());
        }
        let wrong = |why| broken(format!("the list of the speech server is wrong: {why}"));
        Ok(server_voices(&body).map_err(wrong)?)
    }

    /// The sound of `text` by `voice`: a WAV file. It asks again only after a 429, and after a 202: the sentence
    /// waits for its turn in the server. After another failure, the provider of the voice can already have taken the money.
    pub fn sound(&self, voice: &str, text: &str) -> Result<Vec<u8>, Failed> {
        let request = SpeechRequest { voice: voice.to_owned(), text: text.to_owned() };
        let request = serde_json::to_vec(&request).map_err(|why| broken(why.to_string()))?;
        let what = format!("the speech of \"{text}\" failed");
        let mut busy = Duration::ZERO;
        loop {
            let answer = self.asked("speech", Some(request.clone()), &what)?;
            let Response { status, retry_after, body } = answer;
            let pause = Duration::from_secs(retry_after.unwrap_or(PAUSE).max(1));
            match status {
                200 => return Ok(body),
                // Each sentence of a full server gets its turn: only the end of the run ends this wait.
                202 => self.sleep(pause)?,
                429 if busy.saturating_add(pause) <= BUSY => {
                    self.sleep(pause)?;
                    busy += pause;
                }
                422 => {
                    let why = self.why(&body);
                    let message = format!("the speech server refuses the sentence \"{text}\"{why}");
                    let refused = Diagnostic::error(message).code(REFUSED);
                    return Err(refused
                        .hint("change the sentence, or give the video another voice")
                        .into());
                }
                410 => return Err(gone(format!("{what}: HTTP 410{}", self.why(&body))).into()),
                _ => return Err(broken(format!("{what}: HTTP {status}{}", self.why(&body))).into()),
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
