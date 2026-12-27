//! The saved files of the videos of a project (docs/contracts/build-play.md): all that a player needs to play a video with no
//! engine and no code of a chapter. `aula build` and `aula build-cloud` write them.
//!
//! The clock of each voice comes from its real speech, so the picture and the sound agree. The sound has one of two sources
//! ([`Speech`]).

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, HashMap};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_check::steps::{ProjectStep, SceneTimeline, SlideTextsStep};
use aula_check::types::SnapshotMusic;
use aula_contract::{
    CaptionTimes, CaptionWordTimes, ChapterSound, ChapterTimes, ClipKind, ClipTimes, CueTimes,
    NarrationLanguage, ParagraphTimes, PlayerVideo, SavedFile, SavedScene, ServerVoice,
    SpeechClock, SpeechPiece, SpokenCue, SpokenSentence, Starts, VideoMusic, VideoSample,
    VideoTimes, file_name, speech_hash,
};
use aula_diagnostic::Diagnostic;
use aula_narration::captions::{Block, captioned};
use aula_narration::cue::{CueSpeech, CueTime, MeasuredCue, joined, time};
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::Cue;
use aula_narration::speech::SentenceTime;
use aula_narration::stored;
use aula_site::{catalog, stems};
use aula_stage::EmbedKind;
use aula_stage::chapter::FPS;
use aula_stage::music::Bed;
use aula_stage::timeline::{Time, Timed, VideoChapter};
use cached_dag::in_order;
use serde_json::{Value, to_vec};
use sha2::{Digest as _, Sha256};
use tokio::sync::OnceCell;

use super::export::{drawn, mixed, no_music};
use super::speaking::{SpeechCache, key, narrated_line};
use super::{Checking, Written};
use crate::Files;
use crate::chapters::{Failed, Steps};
use crate::draw::{Scene, make_folder, write};
use crate::host::Failure;
use crate::nodes::{Layer, Output, Place, VideoNode, wrong_kind};
use crate::run::Printed;

/// The seconds of a scene of the texts of the slides that show one paragraph.
const TEXT_SECONDS: f64 = 0.1;

/// Where the speech of the videos comes from.
pub(super) enum Speech<'a> {
    /// The asset cache, with the stored speech of each sentence, by the voices of the list. The final sound of each chapter is then a
    /// file: the speech with the music, as in the video of `aula export`.
    Stored(&'a Arc<SpeechCache>, &'a [ServerVoice]),
    /// The browser speaks. The voice of this computer speaks each sentence one time, to measure it.
    Browser,
}

/// The stored speech of a voice.
#[derive(Clone)]
pub struct StoredVoice {
    pub(super) cache: Arc<SpeechCache>,
    pub(super) voice: ServerVoice,
    pub(super) language: NarrationLanguage,
}

impl StoredVoice {
    /// The file of the speech of `sentence`.
    fn file(&self, sentence: &SpokenSentence) -> Result<Vec<u8>, Diagnostic> {
        let path = self.cache.folder.join(speech_hash(&key(&self.voice, self.language, sentence)));
        self.cache.files.read(&path).map_err(|error| {
            let failure = Failure::of_file(&error, &format!("read {}", path.display()));
            Diagnostic::error(failure.message).code("thrown")
        })
    }

    /// The time of each of `cues`, those of chapter `chapter`.
    pub fn times(&self, chapter: usize, cues: &[Cue]) -> Result<Vec<CueTime>, Diagnostic> {
        let sentence = |one: &SpokenSentence| {
            let SpeechClock { samples, words } = SpeechClock::read(&mut &*self.file(one)?)
                .map_err(|error| Diagnostic::error(error.to_string()))?;
            Ok(SentenceTime::Spoken { samples, words, spoken: 0 })
        };
        let cue = |cue: &Cue| {
            let times = cue.spoken_sentences()?.iter().map(sentence).collect::<Result<_, _>>()?;
            let time = time(times, cue.sentence_pause);
            let time = time.ok_or_else(|| cue.no_spoken(chapter as u32))?;
            Ok(CueTime { spoken: None, ..time })
        };
        cues.iter().map(cue).collect()
    }

    /// The speech of each of `cues`.
    pub(super) fn speech(&self, cues: &[Cue]) -> Result<Vec<CueSpeech>, Diagnostic> {
        let sentence = |one: &SpokenSentence| stored::read(&self.file(one)?);
        let cue = |cue: &Cue| {
            let sentences = cue.spoken_sentences()?;
            let sentences = sentences.iter().map(sentence).collect::<Result<_, _>>()?;
            Ok(joined(sentences, cue.sentence_pause))
        };
        cues.iter().map(cue).collect()
    }
}

/// A file that is written in parts, and the SHA-256 of what it has.
struct Hashed {
    file: Box<dyn Write>,
    hash: Sha256,
}

impl Write for Hashed {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let count = self.file.write(bytes)?;
        self.hash.update(&bytes[..count]);
        Ok(count)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

/// The folder of the saved files. The name of a file is the SHA-256 of its bytes, with the extension of a clip or of a PNG
/// file.
pub(super) struct Folder {
    files: Arc<dyn Files>,
    path: PathBuf,
    /// The size of each file in bytes, by its name.
    all: Mutex<HashMap<String, u64>>,
    /// The name of the copy of each clip, by its path in the project.
    clips: Mutex<HashMap<String, String>>,
}

/// The saved files of one video. The chapters add them from more than one thread.
struct Own {
    folder: Arc<Folder>,
    /// The size of each file in bytes, by its name.
    files: Mutex<BTreeMap<String, u64>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Folder {
    /// The folder `path`, new or empty.
    pub(super) fn new(files: Arc<dyn Files>, path: PathBuf) -> Result<Self, Failure> {
        make_folder(&*files, &path)?;
        Ok(Self { files, path, all: Mutex::default(), clips: Mutex::default() })
    }

    /// Copies `file` in parts, and makes the hash of its name from the bytes that the copy has: a clip is large, and a
    /// person can change it during the build. It gives the name and the size.
    fn copy(&self, path: &Path, from: &dyn Files, file: &Path) -> io::Result<(String, u64)> {
        let copy = self.path.join("copy");
        let mut to = Hashed { file: self.files.create(&copy)?, hash: Sha256::new() };
        let size = io::copy(&mut from.open(file)?, &mut to)?;
        let extension = path.extension().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
        let name = format!("{:x}.{extension}", to.hash.finalize());
        self.files.rename(&copy, &self.path.join(&name))?;
        Ok((name, size))
    }
}

impl Own {
    fn new(folder: &Arc<Folder>) -> Arc<Self> {
        Arc::new(Self { folder: Arc::clone(folder), files: Mutex::default() })
    }

    fn add(&self, bytes: &[u8]) -> Result<SavedFile, Failure> {
        self.add_as(file_name(bytes), bytes)
    }

    /// Adds the file `name` with `bytes`. The first one that adds a name writes the file.
    fn add_as(&self, name: String, bytes: &[u8]) -> Result<SavedFile, Failure> {
        let (folder, size) = (&self.folder, bytes.len() as u64);
        let known = lock(&folder.all).insert(name.clone(), size);
        if known.is_none() {
            write(&*folder.files, &folder.path.join(&name), bytes)?;
        }
        lock(&self.files).insert(name.clone(), size);
        Ok(SavedFile { name, bytes: bytes.len() as u32 })
    }

    /// Copies the clip at `path` in the project, or the picture of its sound, from `file` of `from`: the name of the copy.
    fn clip(
        &self,
        path: &str,
        from: &dyn Files,
        file: impl Fn() -> Result<String, Failure>,
    ) -> Result<String, Failure> {
        let folder = &self.folder;
        // One copy at a time: they have one name until their end.
        let mut clips = lock(&folder.clips);
        let name = match clips.get(path) {
            Some(name) => name.clone(),
            None => {
                let file = file()?;
                let (name, size) = folder
                    .copy(Path::new(path), from, Path::new(&file))
                    .map_err(|error| Failure::of_file(&error, &format!("copy {file}")))?;
                lock(&folder.all).insert(name.clone(), size);
                clips.insert(path.to_owned(), name.clone());
                name
            }
        };
        lock(&self.files).insert(name.clone(), lock(&folder.all)[&name]);
        Ok(name)
    }

    fn scene(&self, Scene { bytes, pictures }: &Scene) -> Result<SavedScene, Failure> {
        let scene = self.add(&aula_scene::gzip(bytes))?;
        let pictures = pictures.iter().map(|(_, bytes)| self.add(bytes));
        Ok(SavedScene { scene, pictures: pictures.collect::<Result<_, _>>()? })
    }
}

/// The sample of `time`.
fn sample(time: Time) -> VideoSample {
    VideoSample::new(time.sample as u32)
}

fn caption_times(Block { start, end, lines, shape, words, .. }: Block) -> CaptionTimes {
    let word =
        |(text, start): (String, Option<Time>)| CaptionWordTimes { text, start: start.map(sample) };
    CaptionTimes {
        start: sample(start),
        end: sample(end),
        lines,
        words: words.into_iter().map(word).collect(),
        shape,
    }
}

/// When the parts of the chapters `chapters`, the title card first, start.
fn starts(chapters: &[VideoChapter], end: Time) -> Starts {
    let chapters = chapters.get(1..).unwrap_or_default();
    // The first cue of a chapter is its heading.
    let paragraphs = |chapter: &VideoChapter| {
        chapter.cues.iter().skip(1).map(|(start, _)| start.seconds).collect()
    };
    Starts {
        chapters: chapters.iter().map(|chapter| chapter.start.seconds).collect(),
        paragraphs: chapters.iter().map(paragraphs).collect(),
        end: end.seconds,
    }
}

/// The paragraphs of a chapter with the texts `texts`.
fn paragraph_times(timeline: &SceneTimeline, texts: &[String]) -> Vec<ParagraphTimes> {
    let seconds = |frame: u32| f64::from(frame) / FPS;
    let paragraphs = timeline.paragraphs.iter().zip(texts).enumerate();
    let times = paragraphs.map(|(at, (paragraph, text))| ParagraphTimes {
        text: text.clone(),
        still_seconds: seconds(paragraph.still),
        window_seconds: (seconds(paragraph.window.0), seconds(paragraph.window.1)),
        alt: paragraph.alt.clone(),
        embed: paragraph.has_embed,
        text_seconds: (at as f64 + 0.5) * TEXT_SECONDS,
    });
    times.collect()
}

/// What the browser speaks in a chapter with the timeline `timeline`.
fn spoken(timeline: &SceneTimeline, cues: Vec<MeasuredCue>) -> Vec<SpokenCue> {
    let places = timeline.chapter.cues.iter();
    let cue = |(cue, place): (MeasuredCue, &aula_stage::timeline::CuePlace)| SpokenCue {
        pieces: place
            .pieces
            .iter()
            .map(|piece| SpeechPiece {
                from: piece.from as u32,
                at: piece.at as u32,
                samples: piece.samples as u32,
            })
            .collect(),
        gap: cue.gap,
        loudness: cue.loudness,
        sentences: cue.speech,
    };
    cues.into_iter().zip(places).map(cue).collect()
}

fn time_of(cue: &MeasuredCue) -> CueTime {
    let (words, sentences) = (cue.words.clone(), cue.sentences.clone());
    CueTime { samples: cue.samples, words, sentences, spoken: None }
}

/// What is saved of a video.
pub(super) struct SavedVideo {
    /// The size of each of its files in bytes, by its name.
    pub files: BTreeMap<String, u64>,
    /// The name of the PNG file of its thumbnail. It is one of `files`.
    pub picture: String,
    /// When its parts start, by the id of each voice.
    pub starts: BTreeMap<String, Starts>,
    /// A [`PlayerVideo`].
    pub player: Value,
}

/// What the videos of a build share while they are saved.
struct Saving<'a> {
    speech: &'a Speech<'a>,
    folder: Arc<Folder>,
    /// The number of chapters, by each of their voices, and of those that are saved.
    chapters: usize,
    saved: Cell<usize>,
    /// The number of sentences that the voice of this computer measures, and of those that ended.
    sentences: Cell<usize>,
    measured: Cell<usize>,
    /// What the code of each chapter wrote.
    printed: RefCell<BTreeMap<Place, Vec<Printed>>>,
    /// The first work with an error.
    failed: Cell<Option<Place>>,
}

/// Adds `more` to `count`: its new value.
fn more(count: &Cell<usize>, more: usize) -> usize {
    count.set(count.get() + more);
    count.get()
}

impl Saving<'_> {
    /// Keeps the place of an error of the work `place`.
    fn ended<T>(&self, place: Place, made: Result<T, Failed>) -> Result<T, Failed> {
        if made.is_err() {
            let first = self.failed.get().map_or(place, |first| first.min(place));
            self.failed.set(Some(first));
        }
        made
    }

    /// What the code of the chapters wrote, in their order. After an error, that of the chapters before it: the others did
    /// not all start.
    fn printed(self) -> Vec<Printed> {
        let last = self.failed.get();
        let chapters = self.printed.into_inner().into_iter();
        let shown = chapters.filter(|(place, _)| last.is_none_or(|last| *place <= last));
        shown.flat_map(|(_, printed)| printed).collect()
    }
}

/// A video that is saved.
struct OfVideo<'a> {
    video: &'a Written,
    own: Arc<Own>,
    /// The title and the paragraphs of each chapter, the title card first.
    titles: Vec<String>,
    texts: Vec<Vec<String>>,
    /// The scene of the texts of its paragraphs.
    slide_texts: Vec<Option<SavedScene>>,
    markdown: String,
    /// The music that the browser mixes.
    music: Option<VideoMusic>,
    /// The bed of its music. Its first chapter with a picture gets it.
    bed: OnceCell<Arc<Bed>>,
}

/// A saved chapter: its timeline, its scene and its sound.
pub type SavedChapter = (SceneTimeline, SavedScene, ChapterSound);

/// A drawn chapter, with all that its saved files need.
pub struct ChapterToSave {
    /// `None`: the browser speaks.
    voice: Option<StoredVoice>,
    /// What the browser speaks.
    measured: Vec<MeasuredCue>,
    timeline: SceneTimeline,
    scene: Scene,
    bed: Option<Arc<Bed>>,
    own: Arc<Own>,
    /// Those of the video.
    cues: Arc<Vec<Vec<Cue>>>,
    index: usize,
    count: usize,
}

impl ChapterToSave {
    /// The samples of its final sound: 0 when the browser speaks. The memory is then that of the bytes of a scene.
    pub fn samples_to_mix(&self) -> u32 {
        if self.voice.is_some() { self.timeline.chapter.samples as u32 } else { 0 }
    }

    /// Makes the final sound, and writes the files.
    pub fn save(self) -> Result<SavedChapter, Failed> {
        let Self { voice, measured, timeline, scene, bed, own, cues, index, count } = self;
        let sound = match voice {
            Some(voice) => {
                let speech = voice.speech(&cues[index])?;
                let sound = mixed(bed.as_deref(), &timeline.chapter, &speech, (index, count));
                let sound = sound.map_err(no_music)?;
                let bytes = aula_stage::sound::encode(&sound).map_err(no_music)?;
                let tail = sound.len() as u32 - timeline.chapter.samples as u32;
                ChapterSound::Saved { file: own.add(&bytes)?.name, tail }
            }
            None => {
                let lights = timeline.chapter.lights.iter();
                let lights = lights.map(|&(start, end)| (start as u32, end as u32)).collect();
                ChapterSound::Spoken { cues: spoken(&timeline, measured), lights }
            }
        };
        Ok((timeline, own.scene(&scene)?, sound))
    }
}

/// The place of the chapters of the voice `voice` of the video `video`.
fn place_of(video: usize, voice: usize) -> Place {
    Place { video, voice, ..Place::default() }
}

impl Checking {
    /// The scene of the texts of the slides of each chapter, the title card first: none for a chapter with no paragraph.
    async fn slide_texts(
        &self,
        id: &str,
        texts: &[Vec<String>],
    ) -> Result<Vec<Option<Scene>>, Failed> {
        let step = SlideTextsStep { video: id, chapters: texts, seconds: TEXT_SECONDS };
        let (_, scenes, _) = self.step::<()>(&ProjectStep::SlideTexts(step)).await?;
        let mut scenes = scenes.into_iter();
        let scene = |own: &Vec<String>| {
            let bytes = if own.is_empty() { None } else { scenes.next() };
            bytes.map(|bytes| Scene { bytes, pictures: vec![] })
        };
        Ok(texts.iter().map(scene).collect())
    }

    /// Saves the chapter `index` of a video: its times by the voice `voice`, its picture on them, and its final sound. Its
    /// place in the project is `place`.
    async fn chapter(
        &self,
        saving: &Saving<'_>,
        one: &OfVideo<'_>,
        voice: &ServerVoice,
        place: Place,
    ) -> Result<SavedChapter, Failed> {
        let OfVideo { video, own, bed, .. } = one;
        let (index, count) = (place.chapter, video.cues.len());
        let language = self.project.declared.json.language;
        let voice = match *saving.speech {
            Speech::Stored(cache, _) => {
                Some(StoredVoice { cache: Arc::clone(cache), voice: voice.clone(), language })
            }
            Speech::Browser => None,
        };
        let (times, measured) = match voice.clone() {
            Some(voice) => {
                let cues = Arc::clone(&video.cues);
                let node = VideoNode::StoredTimes { voice, cues, chapter: index };
                match self.runner.run(place, node).await? {
                    Output::Times(times) => (times, vec![]),
                    _ => return Err(wrong_kind()),
                }
            }
            None => {
                let new = |count| _ = more(&saving.sentences, count);
                let done = |count| {
                    let done = more(&saving.measured, count);
                    self.told(narrated_line(done, saving.sentences.get()), true);
                };
                let measured = self.narrator.measure(place, &video.cues[index], new, done).await?;
                (measured.iter().map(time_of).collect(), measured)
            }
        };

        let steps = Steps::new(&self.pool, &video.listed.id, Layer::Draw, place, None);
        let made = drawn(&steps, [(index, &*video.cues[index], times)], |_, _| {}).await;
        saving.printed.borrow_mut().insert(place, steps.printed());
        let made = made?.map_err(Failed::Problems)?.pop();
        let (timeline, scene) =
            made.ok_or_else(|| Failed::Isolate("a chapter has no drawing".to_owned()))?;

        let bed = match (&voice, &video.loaded.look.music) {
            (Some(_), Some(music)) => {
                Some(Arc::clone(bed.get_or_try_init(|| self.bed(music)).await?))
            }
            _ => None,
        };
        let (own, cues) = (Arc::clone(own), Arc::clone(&video.cues));
        let chapter =
            ChapterToSave { voice, measured, timeline, scene, bed, own, cues, index, count };
        let saved = match self.runner.run(place, VideoNode::Save(Box::new(chapter))).await? {
            Output::Saved(saved) => *saved,
            _ => return Err(wrong_kind()),
        };
        let done = more(&saving.saved, 1);
        self.told(format!("saved {done}/{} chapters", saving.chapters), false);
        Ok(saved)
    }

    /// The clips of `chapter`, copied into the files `own`.
    fn clip_times(&self, chapter: &VideoChapter, own: &Own) -> Result<Vec<ClipTimes>, Failure> {
        let copy = |path: &String| own.clip(path, &*self.files, || self.project.file(path));
        let clips = chapter.clips.iter().map(|clip| {
            Ok(ClipTimes {
                path: clip.path.clone(),
                file: copy(&clip.path)?,
                image: clip.image.as_ref().map(copy).transpose()?,
                kind: match clip.kind {
                    EmbedKind::Video => ClipKind::Video,
                    EmbedKind::Sound => ClipKind::Sound,
                },
                start: sample(clip.start),
                end: sample(clip.end),
            })
        });
        clips.collect()
    }

    /// Saves the chapters of a video by the voice `known`: the id of the voice, the name of its file, and when its parts start.
    async fn save_voice(
        &self,
        saving: &Saving<'_>,
        one: &OfVideo<'_>,
        known: &ServerVoice,
        place: Place,
    ) -> Result<(String, String, Starts), Failed> {
        let OfVideo { video, own, titles, texts, slide_texts, markdown, music, .. } = one;
        let Written { loaded, .. } = video;
        let (look, language) = (&loaded.look, self.project.declared.json.language);
        let chapters = (0..video.cues.len()).map(async |chapter| {
            let place = Place { chapter, ..place };
            saving.ended(place, self.chapter(saving, one, known, place).await)
        });
        let made = in_order(chapters).await?;
        let timed: Vec<_> =
            made.iter().map(|(one, ..)| Timed::Drawn(one.chapter.clone())).collect();
        let timed = captioned(&timed, FPS, FrontEnd::of(language));
        let of_video = timed.video.chapters.iter().zip(timed.captions);
        let mut chapters = Vec::new();
        let made = made.into_iter().zip(of_video).enumerate();
        for (index, ((timeline, scene, sound), (of_video, captions))) in made {
            let spans = of_video.cues.iter().zip(&video.cues[index]);
            let cues = spans.map(|((start, end), cue)| CueTimes {
                start: sample(*start),
                end: sample(*end),
                sentences: cue.sentences.len() as u32,
            });
            chapters.push(ChapterTimes {
                title: titles[index].clone(),
                samples: timeline.chapter.samples as u32,
                sound,
                scene,
                width: timeline.width,
                height: timeline.height,
                background: loaded.background.clone(),
                card_seconds: f64::from(timeline.card_frame) / FPS,
                paragraphs: paragraph_times(&timeline, &texts[index]),
                slide_texts: slide_texts[index].clone(),
                cues: cues.collect(),
                clips: self.clip_times(of_video, own)?,
                captions: captions.into_iter().map(caption_times).collect(),
            });
        }
        let file = to_vec(&VideoTimes {
            language,
            notice: look.notice.clone(),
            captions: look.captions,
            markdown: markdown.clone(),
            outlines: timed.outlines,
            music: music.clone(),
            chapters,
        });
        let file = file.map_err(|error| Failed::Isolate(error.to_string()))?;
        let starts = starts(&timed.video.chapters, timed.video.end);
        Ok((known.voice.id.clone(), own.add(&file)?.name, starts))
    }

    /// Writes the files of `video`, which is the video `at` of the build.
    async fn save_video(
        &self,
        saving: &Saving<'_>,
        at: usize,
        video: &Written,
    ) -> Result<SavedVideo, Failed> {
        let speech = saving.speech;
        let own = Own::new(&saving.folder);
        let Written { listed, loaded, text, thumbnail, .. } = video;
        let (id, voices) = (&listed.id, listed.voices());
        let language = self.project.declared.json.language;
        let title = || std::iter::once(loaded.title.clone());
        let titles: Vec<_> = title().chain(text.headings()).collect();
        let texts: Vec<_> = std::iter::once(vec![]).chain(text.paragraphs()).collect();
        let slide_texts = self.slide_texts(id, &texts).await?.into_iter();
        let slide_texts: Vec<_> = slide_texts
            .map(|scene| scene.map(|scene| own.scene(&scene)).transpose())
            .collect::<Result<_, _>>()?;
        let look = &loaded.look;
        let chapters: Vec<_> = titles.iter().cloned().zip(texts.iter().cloned()).skip(1).collect();
        let markdown =
            aula_stage::markdown::video(&loaded.title, &chapters, look.notice.as_deref());
        let live = [catalog::default_voice(language).to_owned()];
        let (voices, narrator, music) = match (speech, &look.music) {
            (Speech::Stored(..), _) => (voices, &look.narrator, None),
            (Speech::Browser, music) => (&live[..], &live[0], music.as_ref()),
        };
        let mut known = match speech {
            Speech::Stored(_, known) => known.to_vec(),
            Speech::Browser => catalog::cloud_voices(language, vec![]),
        };
        known.retain(|one| voices.contains(&one.voice.id));
        let music = music.map(|SnapshotMusic { track, seed }| {
            let stems = stems::pick(track, seed).map_err(no_music)?.files;
            Ok::<_, Failed>(VideoMusic { track: track.clone(), stems })
        });
        let one = OfVideo {
            video,
            own: Arc::clone(&own),
            titles,
            texts,
            slide_texts,
            markdown,
            music: music.transpose()?,
            bed: OnceCell::new(),
        };

        let all = in_order(known.iter().enumerate().map(async |(voice, known)| {
            let place = place_of(at, voice);
            let made = self.save_voice(saving, &one, known, place).await;
            // An error of the voice itself comes after those of its chapters.
            saving.ended(Place { chapter: usize::MAX, ..place }, made)
        }));
        let (mut times, mut all_starts) = (BTreeMap::new(), BTreeMap::new());
        for (id, file, starts) in all.await? {
            times.insert(id.clone(), file);
            all_starts.insert(id, starts);
        }

        let picture = thumbnail.list_picture()?;
        let picture = own.add_as(format!("{}.png", file_name(&picture)), &picture)?.name;
        let thumbnail = own.scene(thumbnail)?;
        let player = serde_json::to_value(PlayerVideo {
            id: id.clone(),
            title: loaded.title.clone(),
            language,
            narrator: narrator.clone(),
            voices: known.into_iter().map(|one| one.voice).collect(),
            thumbnail,
            times,
        });
        Ok(SavedVideo {
            files: std::mem::take(&mut lock(&own.files)),
            picture,
            starts: all_starts,
            player: player.map_err(|error| Failed::Isolate(error.to_string()))?,
        })
    }

    /// Writes the files of `videos` into `folder`. All their chapters are saved at the same time.
    pub(super) async fn save(
        &self,
        videos: &[Written],
        speech: &Speech<'_>,
        folder: Folder,
    ) -> Result<Vec<SavedVideo>, Failed> {
        let voices = |video: &Written| match speech {
            Speech::Stored(..) => video.listed.voices().len(),
            Speech::Browser => 1,
        };
        let chapters = videos.iter().map(|video| video.cues.len() * voices(video)).sum();
        self.told("saving the chapters".to_owned(), false);
        let saving = Saving {
            speech,
            folder: Arc::new(folder),
            chapters,
            saved: Cell::default(),
            sentences: Cell::default(),
            measured: Cell::default(),
            printed: RefCell::default(),
            failed: Cell::default(),
        };
        let videos = videos.iter().enumerate();
        let saved = in_order(videos.map(async |(at, video)| {
            // An error of the video itself comes after those of its chapters.
            let last = Place { chapter: usize::MAX, ..place_of(at, usize::MAX) };
            saving.ended(last, self.save_video(&saving, at, video).await)
        }));
        let saved = saved.await;
        self.print(saving.printed());
        saved
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Disk;

    #[test]
    fn a_saved_picture_has_the_sha_256_of_its_bytes_as_its_name() {
        let temp = tempfile::tempdir().expect("a folder");
        let folder =
            Folder::new(Arc::new(Disk { umask: 0 }), temp.path().to_owned()).expect("a folder");
        let pictures = vec![("logo".to_owned(), b"picture".to_vec())];
        let own = Own::new(&Arc::new(folder));
        let saved = own.scene(&Scene { bytes: b"scene".to_vec(), pictures }).expect("it saves");
        let [picture] = &*saved.pictures else { panic!("{:?}", saved.pictures) };
        assert_eq!(picture.name, file_name(b"picture"));
        let names = [saved.scene.name, picture.name.clone()];
        let files = lock(&own.files);
        assert_eq!(files.len(), 2);
        for name in names {
            let bytes = std::fs::read(temp.path().join(&name)).expect("a file");
            assert_eq!(file_name(&bytes), name);
            assert_eq!(files[&name], bytes.len() as u64);
        }
        assert_eq!(std::fs::read_dir(temp.path()).expect("a folder").count(), 2);
    }
}
