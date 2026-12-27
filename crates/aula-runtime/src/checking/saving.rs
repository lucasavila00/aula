//! The saved files of the videos of a project (docs/contracts/build-play.md): all that a player needs to play a video with no
//! engine and no code of a chapter. `aula build` and `aula build-cloud` write them.
//!
//! The clock of each voice comes from its real speech, so the picture and the sound agree. The sound has one of two sources
//! ([`Speech`]).

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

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
use aula_site::{PageVideo, SavedVideos, catalog, stems};
use aula_stage::EmbedKind;
use aula_stage::chapter::FPS;
use aula_stage::music::Bed;
use aula_stage::timeline::{Time, Timed, VideoChapter};
use serde_json::{Value, to_vec};
use sha2::{Digest as _, Sha256};

use super::export::{mix_memory, mixed, no_music};
use super::speaking::{SpeechCache, key, narrated_line};
use super::{Checking, Written};
use crate::Files;
use crate::chapters::Failed;
use crate::draw::{Scene, make_folder};
use crate::host::Failure;
use crate::runner::in_order;
use crate::speech_server::SpeechServer;
use crate::voice::SENTENCE_MEMORY;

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
pub(super) struct Voice {
    pub cache: Arc<SpeechCache>,
    pub voice: ServerVoice,
    pub language: NarrationLanguage,
}

impl Voice {
    /// The file of the speech of `sentence`.
    fn file(&self, sentence: &SpokenSentence) -> Result<Vec<u8>, Diagnostic> {
        let path = self.cache.folder.join(speech_hash(&key(&self.voice, self.language, sentence)));
        self.cache.files.read(&path).map_err(|error| {
            let failure = Failure::of_file(&error, &format!("read {}", path.display()));
            Diagnostic::error(failure.message).code("thrown")
        })
    }

    /// The time of each of `cues`, those of chapter `chapter`.
    fn times(&self, chapter: usize, cues: &[Cue]) -> Result<Vec<CueTime>, Diagnostic> {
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

/// The sound of a chapter before it is saved.
enum Sound {
    /// The bytes of its file, and the samples of its music after the chapter.
    File(Vec<u8>, u32),
    /// What the browser speaks, and the spans of the light and the focus of the camera.
    Spoken(Vec<SpokenCue>, Vec<(u32, u32)>),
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
pub(super) struct Folder<'a> {
    files: &'a dyn Files,
    path: PathBuf,
    /// The size of each file in bytes, by its name.
    all: HashMap<String, u64>,
    /// Those of the video that is saved now.
    own: BTreeMap<String, u64>,
    /// The name of the copy of each clip, by its path in the project.
    clips: HashMap<String, String>,
}

impl<'a> Folder<'a> {
    /// The folder `path`, new or empty.
    pub(super) fn new(files: &'a dyn Files, path: PathBuf) -> Result<Self, Failure> {
        make_folder(files, &path)?;
        let (all, own) = (HashMap::new(), BTreeMap::new());
        Ok(Self { files, path, all, own, clips: HashMap::new() })
    }

    fn add(&mut self, bytes: &[u8]) -> Result<SavedFile, Failure> {
        self.add_as(file_name(bytes), bytes)
    }

    /// Adds the file `name` with `bytes`.
    fn add_as(&mut self, name: String, bytes: &[u8]) -> Result<SavedFile, Failure> {
        let size = bytes.len() as u64;
        if self.all.insert(name.clone(), size).is_none() {
            let path = self.path.join(&name);
            let failed = |error| Failure::of_file(&error, &format!("write {}", path.display()));
            self.files.write(&path, bytes).map_err(failed)?;
        }
        self.own.insert(name.clone(), size);
        Ok(SavedFile { name, bytes: bytes.len() as u32 })
    }

    /// Copies the clip at `path` in the project, or the picture of its sound, from `file` of `from`: the name of the copy.
    fn clip(
        &mut self,
        path: &str,
        from: &dyn Files,
        file: impl Fn() -> Result<String, Failure>,
    ) -> Result<String, Failure> {
        let name = match self.clips.get(path) {
            Some(name) => name.clone(),
            None => {
                let file = file()?;
                let (name, size) = self
                    .copy(Path::new(path), from, Path::new(&file))
                    .map_err(|error| Failure::of_file(&error, &format!("copy {file}")))?;
                self.all.insert(name.clone(), size);
                self.clips.insert(path.to_owned(), name.clone());
                name
            }
        };
        self.own.insert(name.clone(), self.all[&name]);
        Ok(name)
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

    fn scene(&mut self, Scene { bytes, pictures }: &Scene) -> Result<SavedScene, Failure> {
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

/// The progress of `save`.
struct Progress {
    done: usize,
    count: usize,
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

    /// The drawing of each chapter of `video` on `times`.
    async fn scenes(
        &self,
        video: &Written,
        times: Vec<Vec<CueTime>>,
    ) -> Result<(Vec<SceneTimeline>, Vec<Scene>), Failed> {
        let chapters = video.cues.iter().cloned().zip(times);
        let drawn = self.drawn(&video.listed.id, chapters, |_, _| {}).await?;
        Ok(drawn.map_err(Failed::Problems)?.into_iter().unzip())
    }

    /// The chapters of `video` by `voice`: their pictures on the clock of the voice, and their final sounds.
    async fn voiced(
        &self,
        video: &Written,
        voice: &Voice,
        bed: Option<&Arc<Bed>>,
    ) -> Result<(Vec<SceneTimeline>, Vec<Scene>, Vec<Sound>), Failed> {
        let count = video.cues.len();
        let times = (0..count).map(|at| {
            let (voice, cues) = (voice.clone(), Arc::clone(&video.cues));
            self.runner.run(SENTENCE_MEMORY, move || Ok(voice.times(at, &cues[at])?))
        });
        let (timelines, scenes) = self.scenes(video, in_order(times).await?).await?;
        let sounds = timelines.iter().enumerate().map(|(index, SceneTimeline { chapter, .. })| {
            let (voice, cues) = (voice.clone(), Arc::clone(&video.cues));
            let (bed, chapter) = (bed.cloned(), chapter.clone());
            self.runner.run(mix_memory(chapter.samples as u32), move || {
                let speech = voice.speech(&cues[index])?;
                let sound = mixed(bed.as_deref(), &chapter, &speech, (index, count));
                let sound = sound.map_err(no_music)?;
                let bytes = aula_stage::sound::encode(&sound).map_err(no_music)?;
                Ok(Sound::File(bytes, sound.len() as u32 - chapter.samples as u32))
            })
        });
        let sounds = in_order(sounds).await?;
        Ok((timelines, scenes, sounds))
    }

    /// The chapters of `video` for the voice of the browser: their pictures on the measured clock, and what it speaks.
    async fn measured(
        &self,
        video: &Written,
    ) -> Result<(Vec<SceneTimeline>, Vec<Scene>, Vec<Sound>), Failed> {
        let cues: Vec<_> = video.cues.iter().flatten().collect();
        let done = |done, count| self.told(narrated_line(done, count), true);
        let mut all = self.narrator.measure(&cues, done).await?.into_iter();
        let own = |cues: &Vec<Cue>| all.by_ref().take(cues.len()).collect::<Vec<_>>();
        let measured: Vec<_> = video.cues.iter().map(own).collect();
        let times = measured.iter().map(|own| own.iter().map(time_of).collect()).collect();
        let (timelines, scenes) = self.scenes(video, times).await?;
        let sounds = timelines.iter().zip(measured);
        let sounds = sounds
            .map(|(timeline, own)| {
                let lights = timeline.chapter.lights.iter();
                let lights = lights.map(|&(start, end)| (start as u32, end as u32)).collect();
                Sound::Spoken(spoken(timeline, own), lights)
            })
            .collect();
        Ok((timelines, scenes, sounds))
    }

    /// The clips of `chapter`, copied into `folder`.
    fn clip_times(
        &self,
        chapter: &VideoChapter,
        folder: &mut Folder<'_>,
    ) -> Result<Vec<ClipTimes>, Failure> {
        let mut copy = |path: &String| folder.clip(path, &*self.files, || self.project.file(path));
        let clips = chapter.clips.iter().map(|clip| {
            Ok(ClipTimes {
                path: clip.path.clone(),
                file: copy(&clip.path)?,
                image: clip.image.as_ref().map(&mut copy).transpose()?,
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

    /// Writes the files of `video` into `folder`.
    async fn save_video(
        &self,
        video: &Written,
        speech: &Speech<'_>,
        folder: &mut Folder<'_>,
        progress: &mut Progress,
    ) -> Result<SavedVideo, Failed> {
        let Written { listed, loaded, text, cues, thumbnail, .. } = video;
        let (id, voices) = (&listed.id, listed.voices());
        let language = self.project.declared.json.language;
        let title = || std::iter::once(loaded.title.clone());
        let titles: Vec<_> = title().chain(text.headings()).collect();
        let texts: Vec<_> = std::iter::once(vec![]).chain(text.paragraphs()).collect();
        let slide_texts = self.slide_texts(id, &texts).await?.into_iter();
        let slide_texts: Vec<_> = slide_texts
            .map(|scene| scene.map(|scene| folder.scene(&scene)).transpose())
            .collect::<Result<_, _>>()?;
        let look = &loaded.look;
        let chapters: Vec<_> = titles.iter().cloned().zip(texts.iter().cloned()).skip(1).collect();
        let markdown =
            aula_stage::markdown::video(&loaded.title, &chapters, look.notice.as_deref());
        let bed = match (speech, &look.music) {
            (Speech::Stored(..), Some(music)) => Some(self.bed(music).await?),
            _ => None,
        };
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
        let music = music.transpose()?;

        let (mut times, mut all_starts) = (BTreeMap::new(), BTreeMap::new());
        for voice in &known {
            let (timelines, scenes, sounds) = match *speech {
                Speech::Stored(cache, _) => {
                    let voice = Voice { cache: Arc::clone(cache), voice: voice.clone(), language };
                    self.voiced(video, &voice, bed.as_ref()).await?
                }
                Speech::Browser => self.measured(video).await?,
            };
            let timed: Vec<_> =
                timelines.iter().map(|one| Timed::Drawn(one.chapter.clone())).collect();
            let timed = captioned(&timed, FPS, FrontEnd::of(language));
            let of_video = timed.video.chapters.iter().zip(timed.captions);
            let made = timelines.iter().zip(scenes).zip(sounds).zip(of_video);
            let mut chapters = Vec::new();
            for (index, (((timeline, scene), sound), (of_video, captions))) in made.enumerate() {
                let sound = match sound {
                    Sound::File(bytes, tail) => {
                        ChapterSound::Saved { file: folder.add(&bytes)?.name, tail }
                    }
                    Sound::Spoken(cues, lights) => ChapterSound::Spoken { cues, lights },
                };
                let spans = of_video.cues.iter().zip(&cues[index]);
                let cues = spans.map(|((start, end), cue)| CueTimes {
                    start: sample(*start),
                    end: sample(*end),
                    sentences: cue.sentences.len() as u32,
                });
                chapters.push(ChapterTimes {
                    title: titles[index].clone(),
                    samples: timeline.chapter.samples as u32,
                    sound,
                    scene: folder.scene(&scene)?,
                    width: timeline.width,
                    height: timeline.height,
                    background: loaded.background.clone(),
                    card_seconds: f64::from(timeline.card_frame) / FPS,
                    paragraphs: paragraph_times(timeline, &texts[index]),
                    slide_texts: slide_texts[index].clone(),
                    cues: cues.collect(),
                    clips: self.clip_times(of_video, folder)?,
                    captions: captions.into_iter().map(caption_times).collect(),
                });
                progress.done += 1;
                let Progress { done, count } = progress;
                self.told(format!("saved {done}/{count} chapters"), false);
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
            let id = &voice.voice.id;
            times.insert(id.clone(), folder.add(&file)?.name);
            all_starts.insert(id.clone(), starts(&timed.video.chapters, timed.video.end));
        }

        let picture = thumbnail.list_picture()?;
        let picture = folder.add_as(format!("{}.png", file_name(&picture)), &picture)?.name;
        let thumbnail = folder.scene(thumbnail)?;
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
            files: std::mem::take(&mut folder.own),
            picture,
            starts: all_starts,
            player: player.map_err(|error| Failed::Isolate(error.to_string()))?,
        })
    }

    /// Writes the files of `videos` into `folder`.
    pub(super) async fn save(
        &self,
        videos: &[Written],
        speech: &Speech<'_>,
        mut folder: Folder<'_>,
    ) -> Result<Vec<SavedVideo>, Failed> {
        let voices = |video: &Written| match speech {
            Speech::Stored(..) => video.listed.voices().len(),
            Speech::Browser => 1,
        };
        let count = videos.iter().map(|video| video.cues.len() * voices(video)).sum();
        self.told("saving the chapters".to_owned(), false);
        let mut progress = Progress { done: 0, count };
        let mut saved = Vec::with_capacity(videos.len());
        for video in videos {
            saved.push(self.save_video(video, speech, &mut folder, &mut progress).await?);
        }
        Ok(saved)
    }

    /// The saved files of `aula build --prebuilt`, in the folder `out`: the final sound of each chapter is a file, and the
    /// browser speaks nothing.
    pub(super) async fn saved_prebuilt(
        &self,
        videos: &[Written],
        server: Option<&Arc<SpeechServer>>,
        out: &Path,
    ) -> Result<SavedVideos, Failed> {
        let cache = self.speech_cache().await;
        let voices = self.speak_videos(videos, server, &cache).await?;
        self.saved(videos, &Speech::Stored(&cache, &voices), out).await
    }

    /// The saved files of `aula build`, in the folder `out`.
    pub(super) async fn saved(
        &self,
        videos: &[Written],
        speech: &Speech<'_>,
        out: &Path,
    ) -> Result<SavedVideos, Failed> {
        let folder = Folder::new(&*self.files, out.to_owned())?;
        let saved = self.save(videos, speech, folder).await?;
        let files: BTreeSet<_> = saved.iter().flat_map(|video| video.files.keys()).collect();
        let files = files.into_iter().cloned().collect();
        let ids = videos.iter().map(|video| video.listed.id.clone());
        let page = |one: SavedVideo| PageVideo { player: one.player, thumbnail: one.picture };
        Ok(SavedVideos { files, videos: ids.zip(saved.into_iter().map(page)).collect() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Disk;

    #[test]
    fn a_saved_picture_has_the_sha_256_of_its_bytes_as_its_name() {
        let temp = tempfile::tempdir().expect("a folder");
        let mut folder = Folder::new(&Disk { umask: 0 }, temp.path().to_owned()).expect("a folder");
        let pictures = vec![("logo".to_owned(), b"picture".to_vec())];
        let saved = folder.scene(&Scene { bytes: b"scene".to_vec(), pictures }).expect("it saves");
        let [picture] = &*saved.pictures else { panic!("{:?}", saved.pictures) };
        assert_eq!(picture.name, file_name(b"picture"));
        let names = [saved.scene.name, picture.name.clone()];
        assert_eq!(folder.own.len(), 2);
        for name in names {
            let bytes = std::fs::read(temp.path().join(&name)).expect("a file");
            assert_eq!(file_name(&bytes), name);
            assert_eq!(folder.own[&name], bytes.len() as u64);
        }
        assert_eq!(std::fs::read_dir(temp.path()).expect("a folder").count(), 2);
    }
}
