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

use aula_command::Command;
use aula_contract::{MissingSpeech, NarrationLanguage, SpeechKey, SpokenSentence};
use aula_diagnostic::{Diagnostic, report};
use aula_narration::speech::{SentenceSpeech, warped};
use aula_narration::stored::{bytes, hash, speech_wav};
use aula_site::catalog::default_voice;
use aula_site::paths::resolve;
use url::Url;

use crate::Files;
use crate::chapters::{Failed, guarded};
use crate::checking::problems;
use crate::host::{Failure, read, write_whole};
use crate::hosted::wait;
use crate::limits::Own;
use crate::network::{Request, Response};
use crate::outside::{First, on_thread};
use crate::run::{State, settle};
use crate::voice::{Narrator, VoiceCall};

/// The sentences that the speech server of a host speaks at the same time for a build.
const AT_ONCE: usize = 8;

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
        if hash(&key.voice, key.language, &key.sentence)? != *given {
            let wrong = error(format!("wrong speech hash {given}"));
            return Err(wrong.hint("use the version of aula that made the site").into());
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
    /// The answer of the speech server for `text` by `voice`: a WAV file.
    fn sound(&self, voice: &str, text: &str) -> Result<Vec<u8>, Failed> {
        let mut url = Url::parse(&format!("{}/speech", self.server))
            .map_err(|why| error(format!("the URL {}: {why}", self.server)))?;
        url.query_pairs_mut().append_pair("voice", voice);
        let request = Request {
            url: url.into(),
            method: "POST".to_owned(),
            headers: vec![("Content-Type".to_owned(), "text/plain; charset=utf-8".to_owned())],
            body: Some(text.as_bytes().to_vec()),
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
        let what = format!("the speech of \"{text}\" failed");
        let failed = |failure: Failure| error(format!("{what}: {}", failure.message));
        begun.ok_or_else(ended)?.map_err(failed)?;
        let answer = wait(&got, || self.own.ended()).ok_or_else(ended)?;
        let Response { status, body } = answer.map_err(failed)?;
        if (200..300).contains(&status) {
            return Ok(body);
        }
        let body = String::from_utf8_lossy(&body);
        let body = body.trim();
        let body = if body.is_empty() { String::new() } else { format!(": {body}") };
        let failed = error(format!("{what}: HTTP {status}{body}"));
        Err(failed.hint("fix the cause, and push again").into())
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
        Ok(asked.map_err(|error| Failure::of_file(&error, "stopping"))?)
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
) -> Result<(Vec<MissingSpeech>, impl FnOnce(First) -> Narrating + Send + 'static), Failed> {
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
    Ok((list, move |first| Narrating { first, files, own, narrators, server, out, most }))
}

/// Runs `command`, `aula narrate`: the exit code.
pub fn run(scope: &mut v8::PinScope<'_, '_>, command: &Command) -> Result<i32, String> {
    State::of(scope).for_server();
    let made = match begin(scope, command) {
        Err(failed) => Err(failed),
        Ok((list, narrating)) => {
            let count = list.len();
            let (send, got) = channel();
            let promise = on_thread(
                scope,
                move |first| guarded(|| narrating(first).all(&list)),
                move |scope, promise, made| {
                    let _ = send.send(made);
                    let nothing = v8::undefined(scope).into();
                    v8::Local::new(scope, promise).resolve(scope, nothing);
                },
            );
            settle(scope, promise.ok_or("V8 gives no promise")?)?;
            let made = got.recv().map_err(|error| error.to_string())?;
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
