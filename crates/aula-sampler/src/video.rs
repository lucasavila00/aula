//! The saved video of the staged JSON of its times (`VideoTimes` of the contract), as `aula_stage::saved` takes it.

use aula_contract::{ChapterSound, ChapterTimes, SavedFile, SpokenCue, VideoMusic, VideoTimes};
use aula_stage::loader::Kind;
use aula_stage::music::{Bed, Ducks, Mix, RATE, track};
use aula_stage::saved::{Chapter, File, SavedVideo};
use aula_stage::spoken::{Cue, Script, Sentence};
use aula_stage::timeline::Piece;

/// An open video.
pub struct Video {
    /// The files to load and the sound.
    pub saved: SavedVideo,
    /// The name of each file, by its index: the sound of each chapter of a prebuilt voice, then the scenes and pictures.
    pub names: Vec<String>,
    /// The cues that the browser speaks, of each chapter.
    cues: Vec<Vec<SpokenCue>>,
    music: Option<VideoMusic>,
    /// The samples of each stem that came.
    stems: Vec<Option<Vec<i16>>>,
}

/// The scenes and the pictures of `chapters`, each file one time, with the chapters that show it, and their names.
fn files(chapters: &[ChapterTimes]) -> (Vec<File>, Vec<String>) {
    let (mut files, mut names): (Vec<File>, Vec<String>) = (Vec::new(), Vec::new());
    for (chapter, times) in (0..).zip(chapters) {
        let mut add = |kind: Kind, one: &SavedFile| {
            if let Some(known) = names.iter().position(|name| *name == one.name) {
                files[known].chapters.push(chapter);
            } else {
                files.push(File { kind, bytes: one.bytes, chapters: vec![chapter] });
                names.push(one.name.clone());
            }
        };
        add(Kind::Scene, &times.scene.scene);
        for picture in &times.scene.pictures {
            add(Kind::Picture, picture);
        }
    }
    (files, names)
}

/// The cue `cue` with the types of the sound.
fn cue(cue: &SpokenCue) -> Cue {
    let piece = |one: &aula_contract::SpeechPiece| Piece {
        from: one.from.into(),
        at: one.at.into(),
        samples: one.samples.into(),
    };
    Cue {
        pieces: cue.pieces.iter().map(piece).collect(),
        gap: cue.gap as usize,
        loudness: cue.loudness,
        sentences: cue.sentences.iter().map(|one| one.samples as usize).collect(),
    }
}

impl Video {
    /// Opens the video of the JSON `times`. An error when it is not the times of a video, or when some of its chapters
    /// have a file of their sound and others do not.
    pub fn open(times: &[u8]) -> Result<Video, String> {
        let times: VideoTimes = serde_json::from_slice(times)
            .map_err(|error| format!("the times of the video: {error}"))?;
        let (files, own) = files(&times.chapters);
        let (mut sounds, mut names, mut cues) = (Vec::new(), Vec::new(), Vec::new());
        for chapter in &times.chapters {
            match &chapter.sound {
                ChapterSound::Saved { file, tail } => {
                    sounds.push(Chapter { samples: chapter.samples, tail: *tail });
                    names.push(file.clone());
                }
                ChapterSound::Spoken { cues: own } => cues.push(own.clone()),
            }
        }
        let saved = if cues.is_empty() {
            SavedVideo::new(&sounds, &files)?
        } else if sounds.is_empty() {
            let script = |(chapter, cues): (&ChapterTimes, &Vec<SpokenCue>)| Script {
                samples: chapter.samples as usize,
                cues: cues.iter().map(cue).collect(),
                clips: chapter.clips.iter().map(|clip| (clip.start, clip.end)).collect(),
            };
            let scripts = times.chapters.iter().zip(&cues).map(script).collect();
            SavedVideo::spoken(scripts, times.music.is_some(), &files)?
        } else {
            return Err("some chapters of the video have no file of their sound".to_owned());
        };
        names.extend(own);
        let stems = times.music.as_ref().map_or(0, |music| music.stems.len());
        Ok(Video { saved, names, cues, music: times.music, stems: vec![None; stems] })
    }

    /// Takes the WAV file `wav` of the stem `index` of the music.
    pub fn stem(&mut self, index: usize, wav: &[u8]) -> Result<(), String> {
        let music = self.music.as_ref().ok_or("the video has no music")?;
        let stem = music.stems.get(index).ok_or("the music has no such stem")?;
        let samples = track(&music.track).map(|track| track.loop_samples);
        self.stems[index] = Some(aula_media::stem_samples(wav, &stem.name, RATE as u32, samples)?);
        Ok(())
    }

    /// The player plays the music with the mix `mix` and `ducks`. Each stem is there.
    pub fn music(&mut self, mix: Mix, ducks: &Ducks) -> Result<(), String> {
        let music = self.music.as_ref().ok_or("the video has no music")?;
        let stems = self.stems.clone().into_iter().collect::<Option<Vec<_>>>();
        let stems = stems.ok_or("a stem of the music is not loaded")?;
        self.saved.bed(Bed::of(&music.track, stems, mix, ducks)?);
        Ok(())
    }

    /// The sentence to speak next, as numbers: the indexes of its chapter, of its cue and of itself, then the two samples of
    /// its sound, its tokens and the frames of each token. Empty when there is none.
    pub fn next(&self) -> Vec<u32> {
        let Some(Sentence { chapter, cue, index }) = self.saved.next() else { return Vec::new() };
        let sentence = &self.cues[chapter][cue].sentences[index];
        let place = [chapter, cue, index].map(|n| n as u32);
        let sound = [sentence.sound.0, sentence.sound.1];
        place
            .iter()
            .chain(&sound)
            .chain(&sentence.tokens)
            .chain(&sentence.frames)
            .copied()
            .collect()
    }
}
