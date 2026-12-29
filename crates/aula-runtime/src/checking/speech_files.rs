//! `aula speak`: the sentences of a video, or of a phrase, as WAV files, and the page that plays them.
//!
//! A sentence is that of the final video: it comes from the same script, and its speech has the same file in the asset cache
//! as the speech of `aula export` and of `aula build --prebuilt`. The command does not wait for the checks
//! (docs/adr/79-speech-never-waits-for-the-checks.md): it runs no move of a chapter and draws nothing.

use std::collections::HashSet;
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_check::targets::{RunPlan, RunTarget, paragraph_cue, run_targets};
use aula_check::types::CheckEnd;
use aula_command::Command;
use aula_contract::{NarrationLanguage, ServerVoice};
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::chapters::CheckedPasses;
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::{Cue, CueSentence, sentences_of};
use aula_narration::stored;
use aula_site::catalog::{
    default_voice, language_of, language_of_locale, needs_speech_server, no_such_voice, not_live,
    voice_problem, voice_problems,
};
use aula_site::paths::resolve;
use aula_site::{SoundFile, SoundList};
use aula_stage::ChapterText;
use aula_stage::music::RATE;
use futures_util::future::join_all;

use super::running::Progress;
use super::saving::StoredVoice;
use super::speaking::Speaker;
use super::{Checking, problems, say, text_of};
use crate::Files;
use crate::chapters::{Failed, ScriptRead, Steps, script_of};
use crate::host::{Failure, look};
use crate::nodes::{Place, guarded};
use crate::outside::{First, on_thread};
use crate::player::write_in;
use crate::run::State;
use crate::sounds::{SOUNDS_PAGE, write_page};
use crate::speech_server::SpeechServer;
use crate::voice::{Narrator, VoiceCall};

/// A sentence to speak.
struct Line {
    /// Its file from the folder of its voice, with no `.wav`.
    file: String,
    sentence: CueSentence,
}

/// The voices of a command, and the speech server when one of them needs it.
struct Voices {
    all: Vec<ServerVoice>,
    server: Option<Arc<SpeechServer>>,
}

/// The files of a command.
struct Sounds {
    /// Their folder.
    out: PathBuf,
    title: String,
    lines: Vec<Line>,
}

/// What a command wrote: the lines to print, and the errors of what is not there.
type Written = (Vec<String>, Vec<Diagnostic>);

/// The end of a command that printed its lines.
fn end_of(errors: Vec<Diagnostic>) -> Result<CheckEnd, Failed> {
    if errors.is_empty() {
        Ok(CheckEnd { lines: vec![], ok: true })
    } else {
        Err(Failed::Problems(errors))
    }
}

/// The voices of `--narrator`, each one time.
fn given_voices(command: &Command) -> Vec<String> {
    let mut seen = HashSet::new();
    command.narrators.iter().filter(|id| seen.insert(*id)).cloned().collect()
}

/// The name of the file of a sentence at `place`: `L0131`, or `other` with no place. `used` has the names of the ones before,
/// and the next sentence of a line gets `-2`.
fn file_name(place: Option<&Location>, other: &str, used: &mut HashSet<String>) -> String {
    let name = place.map_or_else(|| other.to_owned(), |place| format!("L{:04}", place.line));
    let mut names = std::iter::once(name.clone()).chain((2..).map(|at| format!("{name}-{at}")));
    let free = names.find(|name| !used.contains(name)).expect("one is free");
    used.insert(free.clone());
    free
}

impl Speaker {
    /// The voices `ids`. Each one can speak here: `aula` has it, or the speech server of `command`.
    async fn voices_of(&self, command: &Command, ids: &[String]) -> Result<Voices, Failed> {
        let tag = self.language.tag();
        for id in ids {
            if let Some(mut problem) = voice_problem(id, self.language) {
                problem.message = format!("--narrator: {}", problem.message);
                return Err(problem.into());
            }
        }
        let server = self.server(command).await?;
        let own = default_voice(self.language);
        let more = format!(", or give --narrator {own} to use the voice of aula");
        if server.is_none()
            && let Some(problem) = not_live(ids, &more)
        {
            return Err(problem.into());
        }
        let known = self.voices(ids, server.as_ref()).await?;
        let voice = |id: &String| {
            let voice = known.iter().find(|one| one.voice.id == *id).cloned();
            voice.ok_or_else(|| {
                let message = format!("the speech server has no voice {id} that speaks {tag}");
                Failed::from(no_such_voice(message, &known))
            })
        };
        Ok(Voices { all: ids.iter().map(voice).collect::<Result<_, _>>()?, server })
    }

    /// Speaks each line of `sounds` in each voice, then writes the files and their page into `files`. An error of a voice stops
    /// no other voice, and the sentences that are spoken get their files. `may_change` says when the command can change a
    /// file.
    async fn write(
        &self,
        Sounds { out, title, lines }: Sounds,
        Voices { all, server }: Voices,
        files: &dyn Files,
        page: &Path,
        may_change: impl Future<Output = Result<(), Failed>>,
    ) -> Result<Written, Failed> {
        // A folder that the command cannot reach is an error before the speech, which can cost money.
        look(files, &out, true)
            .map_err(|error| Failure::of_file(&error, &format!("write into {}", out.display())))?;
        let progress = Progress::new(self.first.clone(), 0, 0);
        let sentences: Vec<_> = lines.iter().map(|line| line.sentence.spoken.clone()).collect();
        let speech = all.iter().enumerate().map(async |(at, voice)| {
            let place = Place { voice: at, ..Place::default() };
            self.speak(&sentences, voice, server.as_ref(), place, &progress).await
        });
        let spoken = join_all(speech).await;
        if let Some(server) = &server {
            server.quiet().await;
        }
        may_change.await?;
        let whole: Vec<_> = spoken.iter().map(Result::is_ok).collect();
        let mut errors = Vec::new();
        for error in spoken.into_iter().filter_map(Result::err).flat_map(problems) {
            // Two voices can have the same one: a limit of the server.
            if !errors.contains(&error) {
                errors.push(error);
            }
        }
        let mut printed = Vec::new();
        let mut sounds = Vec::new();
        let stored: Vec<_> = all
            .into_iter()
            .map(|voice| StoredVoice {
                cache: Arc::clone(&self.cache),
                voice,
                language: self.language,
            })
            .collect();
        for Line { file, sentence: CueSentence { text, place, spoken, .. } } in lines {
            for (voice, &whole) in stored.iter().zip(&whole) {
                if !whole && !voice.has(&spoken)? {
                    continue;
                }
                let id = &voice.voice.voice.id;
                let file = match stored.len() {
                    1 => format!("{file}.wav"),
                    _ => format!("{id}/{file}.wav"),
                };
                let speech = voice.sentence(&spoken)?;
                write_in(files, &out, &file, &stored::wav(&speech))?;
                let seconds = speech.samples.len() as f64 / RATE;
                let from = place.as_ref().map(Location::to_string);
                let path = out.join(&file).display().to_string();
                let line =
                    [Some(path), from.clone(), Some(format!("{seconds:.1} s")), Some(text.clone())];
                printed.push(line.into_iter().flatten().collect::<Vec<_>>().join("  "));
                sounds.push(SoundFile {
                    file,
                    name: id.clone(),
                    text: text.clone(),
                    from,
                    seconds,
                });
            }
        }
        if !sounds.is_empty() {
            printed.push(write_page(files, page, &out, &SoundList { title, sounds })?);
        }
        Ok((printed, errors))
    }
}

/// Which words of the `cues` of a chapter the line `line` gives: a cue, and its words. `text` and `name` are those of the
/// chapter.
fn at_line(
    cues: &[Cue],
    line: u32,
    text: &ChapterText,
    name: &str,
) -> Result<(usize, Range<usize>), Diagnostic> {
    let heading = cues.first().and_then(|cue| cue.place.as_ref());
    let cue = match heading {
        Some(heading) if heading.line == line => 0,
        // The heading is before the paragraphs.
        _ => paragraph_cue(text, name, line)? as usize,
    };
    Ok((cue, cues.get(cue).map_or(0..0, |cue| cue.say_at(line))))
}

/// The lines of the chapter `chapter` that `targets` name, from its `cues`. `text` and `name` are those of the chapter: the
/// title card has no text.
fn lines_of(
    chapter: u32,
    targets: &[RunTarget],
    cues: &[Cue],
    text: Option<&ChapterText>,
    name: &str,
) -> Result<Vec<Line>, Diagnostic> {
    let own = targets.iter().filter(|target| target.chapter == chapter);
    let given = own.map(|target| match target.line.zip(text) {
        Some((line, text)) => at_line(cues, line, text, name).map(Some),
        None => Ok(None),
    });
    let given = given.collect::<Result<Vec<_>, _>>()?;
    let wanted = |at: usize, words: &Range<usize>| {
        given.iter().any(|one| {
            one.as_ref().is_none_or(|(cue, said)| {
                *cue == at && said.start < words.end && words.start < said.end
            })
        })
    };
    // A sentence has the same name when the command speaks only some of them.
    let mut used = HashSet::new();
    let mut lines = Vec::new();
    for (at, cue) in cues.iter().enumerate() {
        for sentence in cue.sentences()? {
            let file = file_name(sentence.place.as_ref(), "title", &mut used);
            if wanted(at, &sentence.words) {
                lines.push(Line { file, sentence });
            }
        }
    }
    Ok(lines)
}

impl Checking {
    /// `aula speak` with a video: the sentences of its chapters, or of the given ones.
    pub(super) async fn speech_files(
        &self,
        cwd: &str,
        command: &Command,
    ) -> Result<CheckEnd, Failed> {
        let selected = self.select().await?;
        let listed = selected.one()?;
        let video = self.project.video(&listed.local_id)?;
        let (out, given) =
            command.positional.split_first().map_or(("", &[][..]), |(out, given)| (out, given));
        let RunPlan { targets, chapters } = run_targets(video.count(), given)?;
        let mut voices = given_voices(command);
        if voices.is_empty() {
            let wrong = voice_problems(&listed.narrator, None, self.speaker.language, &video.place);
            if !wrong.is_empty() {
                let named = wrong.into_iter().map(|one| self.project.named(one));
                return Err(Failed::Problems(named.collect()));
            }
            voices.push(listed.narrator.clone());
        }
        let voices = self.speaker.voices_of(command, &voices).await?;
        let loaded = self.load_one(&selected, chapters.clone()).await?;
        let count = loaded.last_chapter();
        let chapters = chapters.unwrap_or_else(|| (0..=count).collect());
        let steps = Steps::new(&self.runner, &listed.local_id, Place::default(), None);
        let read = script_of(&steps, &self.speaker.narrator, loaded.text, count, &chapters).await;
        self.print(steps.printed());
        let (ScriptRead { text: written, script, passes, .. }, mut errors) = read?;
        let mut lines = Vec::new();
        for CheckedPasses { chapter, text, .. } in passes {
            let name = loaded.names.get(chapter as usize).map_or("", String::as_str);
            let text = text.map(serde_json::from_value);
            let text = text
                .transpose()
                .map_err(|error| Failed::Isolate(format!("the text of a chapter: {error}")))?;
            let cues = script.cues.get(chapter as usize).map_or(&[][..], Vec::as_slice);
            for mut line in lines_of(chapter, &targets, cues, text.as_ref(), name)? {
                if chapters.len() > 1 {
                    line.file = format!("{name}/{}", line.file);
                }
                // The title is in no chapter: its line is that of the video.
                line.sentence.place.get_or_insert_with(|| written.place().clone());
                lines.push(line);
            }
        }
        let sounds =
            Sounds { out: resolve(cwd, out).into(), title: listed.local_id.clone(), lines };
        let page = Path::new(&self.sounds_page);
        let write = self.speaker.write(sounds, voices, &*self.files, page, self.may_change());
        let (lines, unspoken) = write.await?;
        self.say(&lines).await?;
        errors.extend(unspoken);
        end_of(errors)
    }
}

/// The language of `ids`, the voices of a phrase. The first one gives it when the others have it too.
async fn language_of_voices(
    command: &Command,
    ids: &[String],
    first: &First,
) -> Result<NarrationLanguage, Failed> {
    let listed = match &command.speech_server {
        Some(url) if needs_speech_server(ids) => {
            SpeechServer::new(url, first).await?.voices().await?
        }
        _ => vec![],
    };
    let mut languages = Vec::new();
    for id in ids {
        let voice = listed.iter().find(|one| one.voice.id == *id);
        let language = match (language_of(id), voice) {
            (Some(language), _) => language,
            (None, Some(voice)) => {
                let locale = &voice.voice.locale;
                language_of_locale(locale).ok_or_else(|| {
                    let message = format!(
                        "--narrator: \"{id}\" speaks {locale}, and aula has no narration in it"
                    );
                    Diagnostic::error(message)
                        .code("voice-language")
                        .hint("give a voice of en, pt-BR or es")
                })?
            }
            // `voices_of` gives its error.
            (None, None) => continue,
        };
        languages.push((id, language));
    }
    let Some((one, language)) = languages.first().copied() else {
        return Ok(NarrationLanguage::En);
    };
    if let Some((other, second)) = languages.iter().find(|(_, other)| *other != language) {
        let message = format!(
            "--text is one phrase in one language, but {one} speaks {} and {other} speaks {}",
            language.tag(),
            second.tag()
        );
        let error = Diagnostic::error(message).code("voice-language");
        return Err(error
            .hint("run aula speak one time for each language, each with its own --text")
            .into());
    }
    Ok(language)
}

/// `aula speak <out> --text <phrase>`: it needs no project and runs no JavaScript.
pub(super) fn of_phrase(
    scope: &mut v8::PinScope<'_, '_>,
    phrase: &str,
    command: &Command,
    cwd: &str,
) -> Result<Result<CheckEnd, Vec<Diagnostic>>, String> {
    let state = State::of(scope);
    let (first, files) = (First::of(state), Arc::clone(&state.files));
    let page = PathBuf::from(state.modules.next_to_entry(SOUNDS_PAGE));
    let out = command.positional.first().map_or("", String::as_str);
    let out = resolve(cwd, out).into();
    let (command, phrase) = (command.clone(), phrase.to_owned());
    let work = async move || {
        let mut ids = given_voices(&command);
        if ids.is_empty() {
            ids.push(default_voice(NarrationLanguage::En).to_owned());
        }
        let language = language_of_voices(&command, &ids, &first).await?;
        let sentences =
            sentences_of(&phrase, &[], FrontEnd::of(language)).map_err(|mut problem| {
                problem.message = format!("--text: {}", problem.message);
                problem.code("wrong-argument")
            })?;
        let mut used = HashSet::new();
        let line = |sentence| Line { file: file_name(None, "text", &mut used), sentence };
        let lines = sentences.into_iter().map(line).collect();
        let speaker = first.ask(move |scope| {
            let state = State::of(scope);
            let call = VoiceCall { language, cloud: state.host.env().cloud };
            let narrator = Narrator::new(state, None, &call)?;
            Ok::<_, Failure>(Speaker::new(state, narrator, language))
        });
        let speaker = speaker.await?;
        let voices = speaker.voices_of(&command, &ids).await?;
        let sounds = Sounds { out, title: "Speech".to_owned(), lines };
        let (lines, errors) =
            speaker.write(sounds, voices, &*files, &page, async { Ok(()) }).await?;
        first.ask(move |scope| say(State::of(scope), vec![], &text_of(&lines), false)).await?;
        end_of(errors)
    };
    let made = on_thread(scope, async move || guarded(work()).await)?;
    Ok(made.map_err(problems))
}
