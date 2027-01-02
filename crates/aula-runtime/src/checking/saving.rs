//! The saved files of the videos of a project (docs/contracts/build-play.md): all that a player needs to play a video with no
//! engine and no code of a chapter. `aula build` and `aula build-cloud` write them.
//!
//! The clock of each voice comes from its real speech, so the picture and the sound agree. The sound has one of two sources
//! ([`Speech`]).

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use aula_caption::{Block, captioned};
use aula_cdn::Pin;
use aula_check::steps::{ChapterDrawing, DrawKeeps, ParagraphToDraw, SceneDrawn, SlideTextsStep};
use aula_check::types::MusicPick;
use aula_contract::{
    CaptionTimes, CaptionWordTimes, ChapterSound, ChapterTimes, ClipKind, ClipTimes, CueTimes,
    NarrationLanguage, ParagraphTimes, PinnedFile, PlayerVideo, SavedFile, SavedScene, ServerVoice,
    SpeechPiece, SpokenCue, Starts, VideoMusic, VideoSample, VideoTimes, file_name,
};
use aula_diagnostic::Diagnostic;
use aula_media::extension;
use aula_narration::cue::{CueTime, MeasuredCue, joined};
use aula_narration::script::{ScriptCue, SpokenSentence};
use aula_narration::speech::SentenceSpeech;
use aula_narration::stored;
use aula_sound::music::{ChapterPlace, silent_card};
use aula_timing::timeline::{SceneTimeline, Time, VideoChapter};
use aula_timing::{EmbedKind, FPS};
use cached_dag::{both, in_order};
use serde_json::{Value, to_vec};
use sha2::{Digest, Sha256};
use tokio::sync::{OnceCell, oneshot};

use super::mixing::{ChapterToMix, FinalSound, Music, no_music};
use super::running::Progress;
use super::speaking::{Keep, SpeechCache, key};
use super::{Checking, Written};
use crate::chapters::{Failed, Steps, of_json};
use crate::draw::{Scene, make_folder, write};
use crate::host::{Failure, read, remove};
use crate::isolates::Answer;
use crate::load::{FileId, Graph, Hash};
use crate::nodes::{Place, run};
use crate::run::Printed;
use crate::speech_server::SpeechServer;
use crate::{Files, lock};

/// The seconds of a scene of the texts of the slides that show one paragraph.
const TEXT_SECONDS: f64 = 0.1;

/// Where the speech of the videos comes from.
pub(super) enum Speech {
    /// The asset cache. `voices` speak each sentence that it does not have, with `server` or on this computer. The final sound of
    /// each chapter is then a file: the speech with the music.
    Stored { cache: Arc<SpeechCache>, voices: Vec<ServerVoice>, server: Option<Arc<SpeechServer>> },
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
    fn file(&self, sentence: &SpokenSentence) -> Result<Vec<u8>, Failure> {
        let path = self.cache.file(&key(&self.voice, self.language, sentence));
        read(&*self.cache.files, &path.to_string_lossy())
    }

    /// The time of each of `cues`, those of chapter `chapter`, and the hash of all that [`Self::speech`] gives for them.
    pub fn times(
        &self,
        chapter: usize,
        cues: &[ScriptCue],
    ) -> Result<(Vec<CueTime>, Hash), Failed> {
        let mut hash = Sha256::new();
        let mut all = Vec::with_capacity(cues.len());
        for cue in cues {
            let sentences = cue.spoken_sentences()?;
            hash.update((sentences.len() as u64).to_le_bytes());
            hash.update(cue.sentence_pause.to_le_bytes());
            let times = sentences.iter().map(|one| {
                let file = self.file(one)?;
                hash.update(Sha256::digest(&file));
                Ok::<_, Failed>(stored::time(&file)?)
            });
            let time = cue.time(times.collect::<Result<_, _>>()?);
            all.push(time.ok_or_else(|| cue.no_spoken(chapter as u32))?);
        }
        Ok((all, hash.finalize().into()))
    }

    /// Whether the speech of `sentence` is there.
    pub(super) fn has(&self, sentence: &SpokenSentence) -> Result<bool, Failure> {
        self.cache.has(&self.cache.file(&key(&self.voice, self.language, sentence)))
    }

    /// The speech of `sentence`.
    pub(super) fn sentence(&self, sentence: &SpokenSentence) -> Result<SentenceSpeech, Failed> {
        Ok(stored::read(&self.file(sentence)?)?)
    }

    /// The samples of each of `cues`.
    pub(super) fn speech(&self, cues: &[ScriptCue]) -> Result<Vec<Vec<f32>>, Failed> {
        let cue = |cue: &ScriptCue| {
            let sentences = cue.spoken_sentences()?;
            let sentences =
                sentences.iter().map(|one| self.sentence(one)).collect::<Result<_, _>>()?;
            Ok(joined(sentences, cue.sentence_pause))
        };
        cues.iter().map(cue).collect()
    }
}

/// The folder of the saved files. The name of a file is the SHA-256 of its bytes, with the extension of a clip or of a PNG
/// file. The last drop removes the folder when the save did not come to its end.
pub(super) struct Folder {
    files: Arc<dyn Files>,
    path: PathBuf,
    /// The size of each file in bytes, by its name.
    all: Mutex<HashMap<String, u64>>,
    /// Whether it has each file.
    whole: AtomicBool,
}

impl Drop for Folder {
    fn drop(&mut self) {
        if !*self.whole.get_mut() {
            // The error of the command says why its folder is not whole.
            let _ = remove(&*self.files, &self.path);
        }
    }
}

/// The saved files of one video. The chapters add them from more than one thread.
struct Own {
    folder: Arc<Folder>,
    /// The size of each file in bytes, by its name.
    files: Mutex<BTreeMap<String, u64>>,
}

impl Folder {
    /// The folder `path`, new or empty.
    pub(super) fn new(files: Arc<dyn Files>, path: PathBuf) -> Result<Self, Failure> {
        make_folder(&*files, &path)?;
        Ok(Self { files, path, all: Mutex::default(), whole: false.into() })
    }

    /// It has each file: it stays.
    pub(super) fn is_whole(&self) {
        self.whole.store(true, Ordering::Relaxed);
    }
}

impl Own {
    fn new(folder: &Arc<Folder>) -> Arc<Self> {
        Arc::new(Self { folder: Arc::clone(folder), files: Mutex::default() })
    }

    fn add(&self, bytes: &[u8]) -> Result<SavedFile, Failure> {
        self.add_as(file_name(bytes), bytes)
    }

    /// Adds the file `name` with `bytes`.
    fn add_as(&self, name: String, bytes: &[u8]) -> Result<SavedFile, Failure> {
        let to = |path: &Path| write(&*self.folder.files, path, bytes).map(|_| ());
        self.add_with(name, bytes.len() as u64, to)
    }

    /// Adds the file `name` with `size` bytes. The first one that adds a name writes the file with `write`.
    fn add_with(
        &self,
        name: String,
        size: u64,
        write: impl FnOnce(&Path) -> Result<(), Failure>,
    ) -> Result<SavedFile, Failure> {
        let folder = &self.folder;
        let known = lock(&folder.all).insert(name.clone(), size);
        if known.is_none() {
            write(&folder.path.join(&name))?;
        }
        lock(&self.files).insert(name.clone(), size);
        Ok(SavedFile { name, bytes: size as u32 })
    }

    /// Adds a copy of the clip `id` of `graph`, or of the picture of its sound: its name.
    fn clip(&self, graph: &Graph, id: &FileId) -> Result<String, Failure> {
        let hash: String = graph.hash(id)?.iter().map(|byte| format!("{byte:02x}")).collect();
        let name = format!("{hash}.{}", extension(id.as_str()));
        let failed = |error| Failure::of_file(&error, &format!("copy {id}"));
        let (_, size) = graph.files.stat(&graph.path(id), true).map_err(failed)?;
        let to = |path: &Path| graph.copy(id, self.folder.files.create(path).map_err(failed)?);
        Ok(self.add_with(name, size, to)?.name)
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

/// When the parts of the chapters `chapters`, the intro first, start.
fn starts(chapters: &[VideoChapter], end: Time) -> Starts {
    // Cue 0 of a chapter is its card.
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
fn spoken(timeline: &SceneTimeline, cues: &[MeasuredCue]) -> Vec<SpokenCue> {
    let places = timeline.chapter.cues.iter();
    let cue = |(cue, place): (&MeasuredCue, &aula_timing::timeline::CuePlace)| SpokenCue {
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
        mids: cue.mids,
        highs: cue.highs,
        sentences: cue.speech.clone(),
    };
    cues.iter().zip(places).map(cue).collect()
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
pub(super) struct Saving<'a> {
    pub speech: Speech,
    pub folder: Arc<Folder>,
    pub progress: &'a Progress,
    pub texts: &'a ChapterTexts,
}

/// What the code of the chapters wrote while they were saved.
#[derive(Default)]
pub(super) struct ChapterTexts {
    /// What the code of each chapter wrote.
    printed: RefCell<BTreeMap<Place, Vec<Printed>>>,
    /// The first work with an error.
    failed: Cell<Option<Place>>,
}

impl ChapterTexts {
    /// Keeps the place of an error of the work `place`.
    fn ended<T>(&self, place: Place, made: Result<T, Failed>) -> Result<T, Failed> {
        if made.is_err() {
            let first = self.failed.get().map_or(place, |first| first.min(place));
            self.failed.set(Some(first));
        }
        made
    }

    /// The texts in the order of the chapters. After an error, those of the chapters before it: the others did not all start.
    pub(super) fn printed(self) -> Vec<Printed> {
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
    /// The title and the paragraphs of each chapter, the intro first.
    titles: Vec<String>,
    texts: Vec<Vec<String>>,
    /// The scene of the texts of its paragraphs. The first voice draws them.
    slide_texts: OnceCell<Vec<Option<SavedScene>>>,
    markdown: String,
    /// The music that the browser mixes.
    music: Option<VideoMusic>,
    /// The music of its final sounds. Its first chapter with a picture gets the files.
    mixed_music: OnceCell<Arc<Music>>,
}

/// A saved chapter: its timeline, its scene and its sound.
pub type SavedChapter = (SceneTimeline, SavedScene, ChapterSound);

/// The memory to write the files of a chapter: the bytes of its scene and of its sound.
pub const SAVE_MEMORY: u64 = 4 << 20;

/// The speech that gave the times of a chapter.
enum Heard {
    /// That of a voice, with its hash.
    Stored(StoredVoice, Hash),
    /// The browser speaks these cues again.
    Measured(Vec<MeasuredCue>),
}

/// A chapter with its speech and its picture.
struct DrawnChapter {
    heard: Heard,
    timeline: SceneTimeline,
    scene: Scene,
}

/// The sound of a chapter that is saved.
pub enum SoundToSave {
    Final(FinalSound),
    /// The browser speaks these cues.
    Spoken(Vec<MeasuredCue>),
}

/// A drawn chapter, with all that its saved files need.
pub struct ChapterToSave {
    timeline: SceneTimeline,
    scene: Scene,
    sound: SoundToSave,
    own: Arc<Own>,
}

impl ChapterToSave {
    /// Writes the files.
    pub fn save(&self) -> Result<SavedChapter, Failed> {
        let Self { timeline, scene, sound, own } = self;
        let sound = match sound {
            SoundToSave::Final(FinalSound { tail, bytes }) => {
                ChapterSound::Saved { file: own.add(bytes)?.name, tail: *tail }
            }
            SoundToSave::Spoken(measured) => {
                let lights = timeline.chapter.lights.iter();
                let lights = lights.map(|&(start, end)| (start as u32, end as u32)).collect();
                ChapterSound::Spoken { cues: spoken(timeline, measured), lights }
            }
        };
        Ok((timeline.clone(), own.scene(scene)?, sound))
    }
}

/// The place of the chapters of the voice `voice` of the video `video`.
fn place_of(video: usize, voice: usize) -> Place {
    Place { video, voice, ..Place::default() }
}

impl Checking {
    /// Saves the scene of the texts of the slides of each chapter of `one`, the intro first: none for a chapter with no
    /// paragraph.
    async fn slide_texts(
        &self,
        one: &OfVideo<'_>,
        place: Place,
    ) -> Result<Vec<Option<SavedScene>>, Failed> {
        let paragraph = |cue: &ScriptCue| ParagraphToDraw {
            text: cue.text.clone(),
            sentences: cue.sentences.clone(),
        };
        // Cue 0 of a chapter is its card.
        let paragraphs = |cues: &Vec<ScriptCue>| cues.iter().skip(1).map(paragraph).collect();
        let local_id = one.video.listed.local_id.clone();
        let chapters: Vec<Vec<_>> = one.video.cues.iter().map(paragraphs).collect();
        let has_scene: Vec<bool> = chapters.iter().map(|own| !own.is_empty()).collect();
        let step = SlideTextsStep { local_id, chapters, seconds: TEXT_SECONDS };
        let Answer { value, bytes, .. } = run!(self.runner, place, SlideTexts { step })?;
        of_json::<()>(&value)?;
        let mut scenes = bytes.into_iter();
        let scene = |has_scene: bool| {
            let bytes = if has_scene { scenes.next() } else { None };
            bytes.map(|bytes| one.own.scene(&Scene { bytes, pictures: vec![] })).transpose()
        };
        Ok(has_scene.into_iter().map(scene).collect::<Result<_, _>>()?)
    }

    /// Speaks a chapter of a video by the voice `voice`, and draws it on the times of the speech. Its place in the project is
    /// `place`. It gives the problems of the picture, so that the other chapters go on.
    async fn drawn(
        &self,
        saving: &Saving<'_>,
        one: &OfVideo<'_>,
        voice: &ServerVoice,
        place: Place,
    ) -> Result<Result<DrawnChapter, Vec<Diagnostic>>, Failed> {
        let (video, index) = (one.video, place.chapter);
        let language = self.project.declared.json.language;
        let Saving { progress, texts, .. } = saving;
        let cues = &video.cues[index];
        let sentences = cues.iter().map(ScriptCue::spoken_sentences);
        let sentences = sentences.collect::<Result<Vec<_>, _>>()?.concat();
        let (server, keep) = match &saving.speech {
            Speech::Stored { server, .. } => (server.as_ref(), Keep::Sound),
            Speech::Browser => (None, Keep::Measures),
        };
        self.speaker.speak(&sentences, voice, server, keep, place, progress).await?;
        let (times, heard) = match &saving.speech {
            Speech::Stored { cache, .. } => {
                let voice =
                    StoredVoice { cache: Arc::clone(cache), voice: voice.clone(), language };
                let (cues, stored) = (Arc::clone(&video.cues), voice.clone());
                let times =
                    run!(self.runner, place, StoredTimes { voice: stored, cues, chapter: index });
                let (times, speech) = times?;
                (times, Heard::Stored(voice, speech))
            }
            Speech::Browser => {
                let measured = self.speaker.measured(cues, place).await?;
                (measured.iter().map(time_of).collect(), Heard::Measured(measured))
            }
        };

        let steps = Steps::new(&self.runner, &video.listed.local_id, place, None);
        let drawing = ChapterDrawing::new(&video.cues[index], times, DrawKeeps::Scene)?;
        let made = steps.draw(vec![(index as u32, drawing)]).await;
        texts.printed.borrow_mut().insert(place, steps.printed());
        let (value, bytes) = made?.pop().expect("a drawing gives an answer");
        let SceneDrawn { diagnostics, timeline, pictures } = of_json(&value)?;
        let Some((timeline, scene)) = timeline.zip(Scene::of(bytes, pictures)) else {
            return Ok(Err(diagnostics));
        };
        Ok(Ok(DrawnChapter { heard, timeline, scene }))
    }

    /// Saves a chapter of a video, with its final sound: `at` is its place in the video, and `place` that in the project.
    async fn chapter(
        &self,
        saving: &Saving<'_>,
        one: &OfVideo<'_>,
        DrawnChapter { heard, timeline, scene }: DrawnChapter,
        at: ChapterPlace,
        place: Place,
    ) -> Result<SavedChapter, Failed> {
        let OfVideo { video, own, mixed_music, .. } = one;
        let sound = match heard {
            Heard::Stored(voice, speech) => {
                let music = match &video.loaded.look.music {
                    Some(music) => Some(mixed_music.get_or_try_init(|| self.music(music)).await?),
                    None => None,
                };
                let (timeline, music) = (timeline.chapter.clone(), music.map(Arc::clone));
                let cues = Arc::clone(&video.cues);
                let chapter = ChapterToMix { voice, speech, timeline, music, cues, place: at };
                SoundToSave::Final(run!(self.runner, place, Mix { chapter: Box::new(chapter) })?)
            }
            Heard::Measured(cues) => SoundToSave::Spoken(cues),
        };
        let chapter = ChapterToSave { timeline, scene, sound, own: Arc::clone(own) };
        let saved = run!(self.runner, place, Save { chapter: Box::new(chapter) })?;
        saving.progress.saved();
        Ok(*saved)
    }

    /// The clips of `chapter`, copied into the files `own`.
    fn clip_times(&self, chapter: &VideoChapter, own: &Own) -> Result<Vec<ClipTimes>, Failure> {
        let copy = |id: &String| own.clip(&self.project.graph, &self.project.media(id)?);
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
        let count = video.cues.len();
        let chapters = async {
            let drawn = in_order((0..count).map(async |chapter| {
                let place = Place { chapter, ..place };
                saving.texts.ended(place, self.drawn(saving, one, known, place).await)
            }));
            let (mut made, mut problems) = (Vec::new(), Vec::new());
            for one in drawn.await? {
                match one {
                    Ok(chapter) => made.push(chapter),
                    Err(own) => problems.push(own),
                }
            }
            if !problems.is_empty() {
                return Err(Failed::Problems(problems.concat()));
            }
            // The music of a chapter needs the first word of the next one.
            let silent = |DrawnChapter { timeline, .. }: &DrawnChapter| {
                let chapter = &timeline.chapter;
                silent_card(chapter.samples as u32, chapter.cues.iter().map(|cue| &*cue.pieces))
            };
            let at = |index: usize| ChapterPlace {
                index: index as u32,
                count: count as u32,
                paragraph_before: index > 0 && video.cues[index - 1].len() > 1,
                silent_next: made.get(index + 1).and_then(silent),
            };
            let places: Vec<_> = (0..count).map(at).collect();
            in_order(made.into_iter().zip(places).enumerate().map(
                async |(chapter, (drawn, at))| {
                    let place = Place { chapter, ..place };
                    saving.texts.ended(place, self.chapter(saving, one, drawn, at, place).await)
                },
            ))
            .await
        };
        // The speech of the chapters does not wait for this drawing.
        let slide_texts = slide_texts.get_or_try_init(|| self.slide_texts(one, place));
        let (slide_texts, made) = both(slide_texts, chapters).await?;
        let timed: Vec<_> = made.iter().map(|(one, ..)| one.chapter.clone()).collect();
        let timed = captioned(&timed, FPS, language);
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
        let speech = &saving.speech;
        let own = Own::new(&saving.folder);
        let Written { listed, loaded, text, thumbnail, .. } = video;
        let (local_id, voices) = (&listed.local_id, listed.voices());
        let language = self.project.declared.json.language;
        let (titles, texts) = (text.headings(), text.paragraphs());
        let look = &loaded.look;
        let chapters: Vec<_> = titles.iter().cloned().zip(texts.iter().cloned()).collect();
        let markdown = aula_site::video_markdown(&chapters, look.notice.as_deref());
        let live = [aula_voices::live_voice(language).id.to_owned()];
        let (voices, narrator, music) = match (speech, &look.music) {
            (Speech::Stored { .. }, _) => (voices, &look.narrator, None),
            (Speech::Browser, music) => (&live[..], &live[0], music.as_ref()),
        };
        let mut known = match speech {
            Speech::Stored { voices, .. } => voices.clone(),
            Speech::Browser => aula_voices::own_voices().collect(),
        };
        known.retain(|one| voices.contains(&one.voice.id));
        let music = music.map(|MusicPick { track, seed }| {
            let picked = aula_sound::library::pick(track, seed).map_err(no_music)?;
            let pinned =
                |file: &Pin| PinnedFile { key: file.key.into(), sha256: file.sha256.into() };
            let stems = picked.files.iter().map(pinned).collect();
            Ok::<_, Failed>(VideoMusic { track: track.clone(), stems })
        });
        let one = OfVideo {
            video,
            own: Arc::clone(&own),
            titles,
            texts,
            slide_texts: OnceCell::new(),
            markdown,
            music: music.transpose()?,
            mixed_music: OnceCell::new(),
        };

        let all = in_order(known.iter().enumerate().map(async |(voice, known)| {
            let place = place_of(at, voice);
            let made = self.save_voice(saving, &one, known, place).await;
            // An error of the voice itself comes after those of its chapters.
            saving.texts.ended(Place { chapter: usize::MAX, ..place }, made)
        }));
        let (mut times, mut all_starts) = (BTreeMap::new(), BTreeMap::new());
        for (id, file, starts) in all.await? {
            times.insert(id.clone(), file);
            all_starts.insert(id, starts);
        }

        let no_thumbnail = || Failed::Isolate(format!("the video {local_id} has no thumbnail"));
        // The speech and the chapters did not wait for it.
        let thumbnail = thumbnail.as_ref().ok_or_else(no_thumbnail)?.get().await?;
        let thumbnail = thumbnail.as_ref().as_ref().map_err(|_| no_thumbnail())?;
        let picture = thumbnail.list_picture()?;
        let picture = own.add_as(format!("{}.png", file_name(&picture)), &picture)?.name;
        let thumbnail = own.scene(thumbnail)?;
        let player = serde_json::to_value(PlayerVideo {
            local_id: local_id.clone(),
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

    /// Saves the videos that `videos` give, all at the same time: `None` for one that its check gives no script.
    pub(super) async fn save(
        &self,
        saving: &Saving<'_>,
        videos: Vec<oneshot::Receiver<Arc<Written>>>,
    ) -> Result<Vec<Option<SavedVideo>>, Failed> {
        let videos = videos.into_iter().enumerate();
        in_order(videos.map(async |(at, video)| {
            let Ok(video) = video.await else { return Ok(None) };
            // An error of the video itself comes after those of its chapters.
            let last = Place { chapter: usize::MAX, ..place_of(at, usize::MAX) };
            saving.texts.ended(last, self.save_video(saving, at, &video).await.map(Some))
        }))
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cached_dag::Disk;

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
