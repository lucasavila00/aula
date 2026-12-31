//! The speech server of `--speech-server` (docs/contracts/speech-server.md): all that the program knows of it is in this
//! file. It speaks each voice that is not one of aula. Only native code asks it, with a client of its own: the code of a
//! project gets no address and no answer. The path of its URL can be a secret, so no text has it.

use std::num::NonZeroU32;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use aula_contract::{Dollars, SPEECH_COST, ServerVoice, SpeechRequest};
use aula_diagnostic::{Diagnostic, plural};
use aula_narration::script::SpokenSentence;
use aula_voices::server_voices;
use reqwest::header::{HeaderMap, RETRY_AFTER};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::sleep;
use url::{Position, Url};

use crate::chapters::Failed;
use crate::command::Command;
use crate::host::Failure;
use crate::network::{Client, Request, Response};
use crate::outside::First;
use crate::run::State;
use crate::{MayFetch, lock};

/// The most time that a request waits after the answers "too many requests", and the seconds between two tries when the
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
    turns: Arc<Turns>,
}

/// The turn of a sentence. It has it until its speech is saved.
pub type Turn = OwnedSemaphorePermit;

/// The turns of the sentences of a run, and what the speech server took for them.
pub struct Turns {
    free: Arc<Semaphore>,
    at_once: u32,
    spent: Mutex<Spent>,
}

/// The sentences that the speech server spoke, and the cost of all its answers.
struct Spent {
    sentences: usize,
    cost: Dollars,
}

impl Turns {
    pub fn new(at_once: NonZeroU32) -> Self {
        let at_once = at_once.get();
        let spent = Mutex::new(Spent { sentences: 0, cost: Dollars::ZERO });
        Self { free: Arc::new(Semaphore::new(at_once as usize)), at_once, spent }
    }

    /// Waits until no sentence has a turn.
    pub async fn quiet(&self) {
        let _ = self.free.acquire_many(self.at_once).await;
    }

    /// The line with the new sentences and their cost, for a person. `None`: the server spoke none and took no money.
    pub fn spent(&self) -> Option<String> {
        let Spent { sentences, cost } = &*lock(&self.spent);
        let is_some = *sentences > 0 || *cost != Dollars::ZERO;
        let count = || plural(*sentences, "new sentence", "new sentences");
        is_some.then(|| format!("{}, {}", count(), cost.for_person()))
    }

    fn spend(&self, sentences: usize, cost: Dollars) {
        let mut spent = lock(&self.spent);
        spent.sentences += sentences;
        spent.cost += cost;
    }
}

/// The answer to the request for a sound.
pub enum Answer {
    /// The sound: a WAV file.
    Sound(Vec<u8>),
    /// The server has no place for the sentence now.
    Later(Later),
}

/// When to ask again.
pub struct Later {
    pub pause: Duration,
    /// How long the request waits in all after the answers "too many requests".
    pub busy: Duration,
}

impl Later {
    /// After the answer "too many requests" with `headers`, to a request that waited for `busy`. `None`: it waited for too
    /// long.
    fn after(headers: &HeaderMap, busy: Duration) -> Option<Self> {
        let pause = pause(headers);
        let busy = busy.saturating_add(pause);
        (busy <= BUSY).then_some(Self { pause, busy })
    }
}

/// The time that the server gives before the next try.
fn pause(headers: &HeaderMap) -> Duration {
    let seconds =
        headers.get(RETRY_AFTER).and_then(|value| value.to_str().ok()?.trim().parse().ok());
    Duration::from_secs(seconds.unwrap_or(PAUSE).max(1))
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

impl SpeechServer {
    /// The server of `--speech-server` of `command`, for the run of `first`.
    pub async fn of(command: &Command, first: &First) -> Result<Option<Arc<Self>>, Failed> {
        let Some(url) = &command.speech_server else { return Ok(None) };
        Ok(Some(Arc::new(Self::new(url, first).await?)))
    }

    /// The server at `url`, for the run of `first`.
    async fn new(url: &str, first: &First) -> Result<Self, Failed> {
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
            let State { host, files, outside, own, .. } = State::of(scope);
            let client = outside.client(&mut **host, &**files)?.only(may_fetch)?;
            Ok::<_, Failure>((client, Arc::clone(&own.turns)))
        });
        let (client, turns) = client.await?;
        Ok(Self { url, secret, client, turns })
    }

    /// Waits for a turn. The sentences get one in the order in which they wait.
    pub async fn turn(&self) -> Result<Turn, Failed> {
        let turn = Arc::clone(&self.turns.free).acquire_owned().await;
        turn.map_err(|error| Failed::Isolate(error.to_string()))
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
    async fn asked(
        &self,
        path: &str,
        body: Option<Vec<u8>>,
        what: &str,
    ) -> Result<Response, Failed> {
        let json = ("Content-Type".to_owned(), "application/json".to_owned());
        let request = Request {
            url: format!("{}/{path}", self.url),
            method: if body.is_some() { "POST" } else { "GET" }.to_owned(),
            headers: body.iter().map(|_| json.clone()).collect(),
            body,
        };
        let answer = self.client.fetch(request).await;
        let failed = |failure: Failure| broken(format!("{what}: {}", self.clean(&failure.message)));
        Ok(answer.map_err(failed)?)
    }

    /// Waits until it speaks no sentence of the run: each one that it spoke is then stored.
    pub async fn quiet(&self) {
        self.turns.quiet().await;
    }

    /// The voices that it speaks.
    pub async fn voices(&self) -> Result<Vec<ServerVoice>, Failed> {
        let what = "the speech server gave no list of its voices";
        let mut busy = Duration::ZERO;
        let Response { status, body, .. } = loop {
            let answer = self.asked("voices", None, what).await?;
            let later = (answer.status == 429).then(|| Later::after(&answer.headers, busy));
            let Some(later) = later.flatten() else { break answer };
            sleep(later.pause).await;
            busy = later.busy;
        };
        if status != 200 {
            let message = format!("{what}: HTTP {status}{}", self.why(&body));
            let error = if [404, 410].contains(&status) { gone(message) } else { broken(message) };
            return Err(error.into());
        }
        let wrong = |why| broken(format!("the list of the speech server is wrong: {why}"));
        Ok(server_voices(&body).map_err(wrong)?)
    }

    /// Asks for the sound of `sentence` by `voice`. `busy` is that of the last `Later` of the sentence. Ask again only after
    /// `Answer::Later`: after another failure, the provider of the voice can already have taken the money.
    pub async fn sound(
        &self,
        voice: &str,
        sentence: &SpokenSentence,
        busy: Duration,
    ) -> Result<Answer, Failed> {
        let SpokenSentence { plain: text, ipa, .. } = sentence;
        let request =
            SpeechRequest { voice: voice.to_owned(), text: text.clone(), ipa: ipa.clone() };
        let request = serde_json::to_vec(&request).map_err(|why| broken(why.to_string()))?;
        let what = format!("the speech of \"{text}\" failed");
        let Response { status, headers, body } = self.asked("speech", Some(request), &what).await?;
        let cost = Dollars::of_header(headers.get(SPEECH_COST).map(|cost| cost.as_bytes()));
        // Only a sound must have its cost. The error of another answer says more than that of its header.
        let spoken = status == 200 && cost.is_ok();
        self.turns.spend(usize::from(spoken), cost.clone().unwrap_or(Dollars::ZERO));
        if status == 429
            && let Some(later) = Later::after(&headers, busy)
        {
            return Ok(Answer::Later(later));
        }
        let error = match status {
            200 => match cost {
                Ok(_) => return Ok(Answer::Sound(body)),
                Err(why) => broken(format!("{what}: the speech server gave a sound, but {why}")),
            },
            // Each sentence of a full server gets its turn: only the end of the run ends this wait.
            202 => return Ok(Answer::Later(Later { pause: pause(&headers), busy })),
            422 => {
                let why = self.why(&body);
                let message = format!("the speech server refuses the sentence \"{text}\"{why}");
                let refused = Diagnostic::error(message).code(REFUSED);
                refused.hint("change the sentence, or give the video another voice")
            }
            402 => {
                let why = self.why(&body);
                broken(format!("{what}: the speech is over a limit: HTTP 402{why}")).hint(
                    "wait until the limit permits more speech, or ask the person who runs the speech server for a higher limit",
                )
            }
            410 => gone(format!("{what}: HTTP 410{}", self.why(&body))),
            _ => broken(format!("{what}: HTTP {status}{}", self.why(&body))),
        };
        Err(error.into())
    }
}
