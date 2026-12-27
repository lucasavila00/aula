//! `aula narrate`: the speech of a list of sentences, each in a file with the name of its hash (docs/contracts/build-play.md).
//! It uses no project and no JavaScript. The voice of this computer speaks its sentences here, and the speech server of the
//! host speaks those of the other voices.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};

use aula_command::Command;
use aula_contract::{
    MissingSpeech, NarrationLanguage, SpeechKey, SpeechRequest, SpokenSentence, speech_hash,
};
use aula_diagnostic::{Diagnostic, report};
use aula_narration::speech::{SentenceSpeech, warped};
use aula_narration::stored::{bytes, speech_wav};
use aula_site::catalog::default_voice;
use aula_site::paths::resolve;

use crate::Files;
use crate::chapters::{Failed, guarded};
use crate::checking::problems;
use crate::host::{Failure, read, write_whole};
use crate::hosted::wait;
use crate::limits::{LOOK, Own};
use crate::network::{Request, Response};
use crate::outside::{First, on_thread};
use crate::run::State;
use crate::voice::{Narrator, VoiceCall};

/// The sentences that the speech server of a host speaks at the same time for a build.
const AT_ONCE: usize = 8;
/// The most time that a sentence waits for a speech server that says "try again later", and the seconds between two tries
/// when it does not give them.
const BUSY: Duration = Duration::from_secs(120);
const PAUSE: u64 = 5;

fn error(message: String) -> Diagnostic {
    Diagnostic::error(message).code("api-error")
}

/// Whether the voice of this computer speaks for `key`.
fn live(SpeechKey { voice, language, .. }: &SpeechKey) -> bool {
    voice == default_voice(*language)
}

/// The sentences of the list `file`, each with the right hash and one time.
fn sentences(files: &dyn Files, file: &str) -> Result<Vec<MissingSpeech>, Failed> {
    let list: Vec<MissingSpeech> = serde_json::from_slice(&read(files, file)?).map_err(|why| {
        error(format!("invalid list of missing speech: {why}"))
            .hint("give a list of `MissingSpeech`: docs/contracts/build-play.md has its form")
    })?;
    let mut hashes = HashSet::new();
    for MissingSpeech { hash: given, key } in &list {
        if speech_hash(key) != *given {
            let wrong = error(format!("wrong speech hash {given}"));
            return Err(wrong.hint("give the SHA-256 of the JSON of `key`").into());
        }
        if !hashes.insert(given) {
            return Err(error(format!("duplicate speech {given}")).into());
        }
    }
    Ok(list)
}

/// `aula narrate`, on its thread.
struct Narrating {
    first: First,
    files: Arc<dyn Files>,
    own: Own,
    narrators: HashMap<NarrationLanguage, Narrator>,
    /// The URL of the speech server of the host.
    server: String,
    /// The folder of the speech.
    out: String,
    /// How many sentences run at the same time.
    most: usize,
}

impl Narrating {
    /// The answer of the speech server for `text` by `voice`.
    fn asked(&self, voice: &str, text: &str) -> Result<Response, Failed> {
        let body = SpeechRequest { voice: voice.to_owned(), text: text.to_owned() };
        let body = serde_json::to_vec(&body).map_err(|why| error(why.to_string()))?;
        let request = Request {
            url: format!("{}/speech", self.server),
            method: "POST".to_owned(),
            headers: vec![("Content-Type".to_owned(), "application/json".to_owned())],
            body: Some(body),
        };
        let (send, got) = channel();
        let begun = self.first.ask(move |scope| {
            let State { host, files, outside, .. } = State::of(scope);
            let client = outside.client(&mut **host, &**files)?;
            let answer = async move |_| client.fetch(request).await;
            outside.spawn(answer, move |answer| {
                let _ = send.send(answer);
            })
        });
        let failed = |failure: Failure| {
            error(format!("the speech of \"{text}\" failed: {}", failure.message))
        };
        begun.ok_or_else(ended)?.map_err(failed)?;
        let answer = wait(&got, || self.own.ended()).ok_or_else(ended)?;
        Ok(answer.map_err(failed)?)
    }

    /// The sound of `text` by `voice`: a WAV file (docs/contracts/speech-server.md). It asks again only after a 429: after
    /// another failure, the provider of the voice can already have taken the money.
    fn sound(&self, voice: &str, text: &str) -> Result<Vec<u8>, Failed> {
        let start = Instant::now();
        loop {
            let Response { status, retry_after, body } = self.asked(voice, text)?;
            if status == 200 {
                return Ok(body);
            }
            let pause = Duration::from_secs(retry_after.unwrap_or(PAUSE).max(1));
            if status == 429 && start.elapsed().saturating_add(pause) <= BUSY {
                let next = Instant::now() + pause;
                while let Some(left) = next.checked_duration_since(Instant::now()) {
                    if self.own.ended() {
                        return Err(ended());
                    }
                    thread::sleep(left.min(LOOK));
                }
                continue;
            }
            let why = String::from_utf8_lossy(&body);
            let why = why.trim();
            let why = if why.is_empty() { String::new() } else { format!(": {why}") };
            return Err(match status {
                422 => error(format!("the speech server refuses the sentence \"{text}\"{why}"))
                    .hint("change the sentence, or give the video another voice"),
                _ => error(format!("the speech of \"{text}\" failed: HTTP {status}{why}"))
                    .hint("correct the speech server of the install, then build again"),
            }
            .into());
        }
    }

    /// The speech of `key`. The speech server gives a sound with no word times: they come from the speech of the voice of this
    /// computer.
    fn speech(&self, key: &SpeechKey) -> Result<SentenceSpeech, Failed> {
        let SpokenSentence { plain, .. } = &key.sentence;
        let sound = if live(key) { None } else { Some(self.sound(&key.voice, plain)?) };
        let speech = self.narrators[&key.language].sentence(&key.sentence)?;
        Ok(match sound {
            None => speech,
            Some(sound) => warped(&speech_wav(&sound)?, plain, &speech)?,
        })
    }

    /// Whether the host asked the command to end.
    fn stopping(&self) -> Result<bool, Failed> {
        let asked = self.first.ask(|scope| State::of(scope).host.stopping()).ok_or_else(ended)?;
        Ok(asked.map_err(|error| Failure::of_file(&error, "watch for SIGTERM"))?)
    }

    /// Makes the speech of each sentence of `list`, and gives how many it made. After an error, or when the host asked the
    /// command to end, it starts no other sentence, and those that it started end.
    fn all(&self, list: &[MissingSpeech]) -> Result<usize, Failed> {
        let (next, done) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let count = list.len();
        let work = || {
            while let Some(MissingSpeech { hash, key }) =
                list.get(next.fetch_add(1, Ordering::Relaxed))
                && !self.stopping()?
            {
                let speech = bytes(&self.speech(key)?);
                // The host keeps the speech while this command runs: a file with the name of a hash is complete.
                write_whole(&*self.files, &Path::new(&self.out).join(hash), &speech)?;
                let done = done.fetch_add(1, Ordering::Relaxed) + 1;
                let line = format!("narrated {done}/{count} sentences");
                self.first.tell(move |scope| {
                    // An output that is closed gives its error at the last line.
                    let _ = State::of(scope).working(&line);
                });
            }
            Ok(())
        };
        let work = || work().inspect_err(|_| next.store(count, Ordering::Relaxed));
        thread::scope(|scope| {
            let threads: Vec<_> =
                (0..self.most.min(count)).map(|_| scope.spawn(|| guarded(work))).collect();
            let end = |thread: thread::ScopedJoinHandle<'_, _>| {
                thread.join().unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            };
            threads.into_iter().map(end).collect::<Vec<_>>().into_iter().collect::<Result<(), _>>()
        })?;
        Ok(done.into_inner())
    }
}

fn ended() -> Failed {
    Failed::Isolate("the run ended".to_owned())
}

/// The last line of the command, which made `made` sentences of `count`.
fn last_line(made: usize, count: usize) -> String {
    let sentences = if made == 1 { "sentence" } else { "sentences" };
    let of = if made < count {
        format!(" of {count}: the host stopped the command")
    } else {
        String::new()
    };
    format!("aula narrate: {made} {sentences}{of}\n")
}

/// What the command makes, before its thread starts.
fn begin(
    scope: &mut v8::PinScope<'_, '_>,
    command: &Command,
) -> Result<(Vec<MissingSpeech>, Narrating), Failed> {
    let state = State::of(scope);
    let place = |at: usize| command.positional.get(at).map_or("", String::as_str);
    let server = command.narrator_url.as_deref().ok_or_else(|| {
        let error = Diagnostic::error("narrate needs --narrator-url").code("wrong-argument");
        error.hint("run `aula narrate --help`")
    })?;
    let server = server.strip_suffix('/').unwrap_or(server).to_owned();
    let list = sentences(&*state.files, place(0))?;
    let env = state.host.env();
    let mut narrators = HashMap::new();
    for language in list.iter().map(|one| one.key.language) {
        if let Entry::Vacant(place) = narrators.entry(language) {
            let call = VoiceCall { language, cloud: env.cloud.clone() };
            place.insert(Narrator::new(state, &call)?);
        }
    }
    let most = if list.iter().all(|one| live(&one.key)) {
        state.jobs.at_once(state.free_memory()) as usize
    } else {
        AT_ONCE
    };
    let (files, own) = (Arc::clone(&state.files), state.own.clone());
    let out = resolve(&env.cwd, place(1));
    Ok((list, Narrating { first: First::of(state), files, own, narrators, server, out, most }))
}

/// Runs `command`, `aula narrate`: the exit code.
pub fn run(scope: &mut v8::PinScope<'_, '_>, command: &Command) -> Result<i32, String> {
    State::of(scope).for_server();
    let made = match begin(scope, command) {
        Err(failed) => Err(failed),
        Ok((list, narrating)) => {
            let count = list.len();
            let made = on_thread(scope, move || guarded(|| narrating.all(&list)))?;
            made.map(|made| last_line(made, count))
        }
    };
    let (text, message) = match made {
        Ok(line) => (line, false),
        Err(failed) => (report::text(&problems(failed)), true),
    };
    State::of(scope).say(&text, message).map_err(|failure| failure.message)?;
    Ok(i32::from(message))
}
