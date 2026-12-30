//! The saved video of the staged JSON of its times (`VideoTimes` of the contract), as [`crate::saved`] takes it.

use std::sync::Arc;

use crate::loader::Kind;
use crate::saved::{Chapter, File, SavedVideo};
use crate::spoken::{Cue, Script, Sentence};
use aula_contract::{
    ChapterSound, ChapterTimes, ClipTimes, SavedFile, SpokenCue, VideoMusic, VideoTimes,
};
use aula_sound::loudness::Levels;
use aula_sound::music::{Bed, Ducks, Mix, STEM_RATE, Take, track};
use aula_timing::timeline::Piece;

/// An open video.
pub struct Video {
    /// The files to load and the sound.
    pub saved: SavedVideo,
    /// The name of each file, by its index: the sound of each chapter of a prebuilt voice, then the scenes and pictures.
    pub names: Vec<String>,
    /// The cues that the browser speaks, of each chapter.
    cues: Vec<Vec<SpokenCue>>,
    music: Option<VideoMusic>,
    /// The take of each stem that came. A new mix uses it again.
    stems: Vec<Option<Arc<Take>>>,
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
        levels: Levels { loudness: cue.loudness, mids: cue.mids, highs: cue.highs },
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
        let mut all_lights = Vec::new();
        for chapter in &times.chapters {
            match &chapter.sound {
                ChapterSound::Saved { file, tail } => {
                    sounds.push(Chapter { samples: chapter.samples, tail: *tail });
                    names.push(file.clone());
                }
                ChapterSound::Spoken { cues: own, lights } => {
                    cues.push(own.clone());
                    all_lights.push(lights.clone());
                }
            }
        }
        let saved = if cues.is_empty() {
            SavedVideo::new(&sounds, &files)?
        } else if sounds.is_empty() {
            let mut start = 0;
            let script = |((chapter, cues), lights): ((&ChapterTimes, &Vec<SpokenCue>), _)| {
                let span =
                    |clip: &ClipTimes| (clip.start.in_chapter(start), clip.end.in_chapter(start));
                let clips = chapter.clips.iter().map(span).collect();
                start += chapter.samples;
                Script {
                    samples: chapter.samples as usize,
                    cues: cues.iter().map(cue).collect(),
                    clips,
                    lights,
                }
            };
            let scripts = times.chapters.iter().zip(&cues).zip(all_lights).map(script).collect();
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
        let samples = aula_media::stem_samples(wav, &stem.name, STEM_RATE, samples)?;
        self.stems[index] = Some(Take::of_stem(&samples)?);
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
    /// its sound, the number of its tokens, the tokens, the frames and the word of each token, and the characters of its words.
    /// Empty when there is none.
    pub fn next(&self) -> Vec<u32> {
        let Some(Sentence { chapter, cue, index }) = self.saved.next() else { return Vec::new() };
        let sentence = &self.cues[chapter][cue].sentences[index];
        let place = [chapter, cue, index].map(|n| n as u32);
        let head = [sentence.sound.0, sentence.sound.1, sentence.tokens.len() as u32];
        place
            .iter()
            .chain(&head)
            .chain(&sentence.tokens)
            .chain(&sentence.frames)
            .chain(&sentence.words)
            .copied()
            .chain(sentence.text.chars().map(u32::from))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use aula_sound::mix::{ChapterMix, Part, join};
    use aula_sound::music::{Chapter, Ducks, Span, SpanKind, TRACKS};
    use aula_timing::SAMPLE_RATE;
    use serde_json::{Value, json};

    use super::*;

    const SAMPLES: u32 = 480_000;

    /// A chapter with no speech, the clips `clips` and the lights `lights`.
    fn chapter(clips: &Value, lights: &Value) -> Value {
        json!({
            "title": "", "samples": SAMPLES, "sound": { "kind": "spoken", "cues": [], "lights": lights },
            "scene": { "scene": { "name": "scene", "bytes": 1 }, "pictures": [] },
            "width": 854, "height": 480, "background": "#000", "cardSeconds": 0.0,
            "paragraphs": [], "cues": [], "clips": clips, "captions": [],
        })
    }

    #[test]
    fn the_music_goes_down_at_a_clip_and_a_light_of_a_later_chapter() {
        // In the file, the clip starts 120,000 samples after the start of its chapter, which is the second one.
        let clip = json!({ "path": "clip.mp4", "file": "clip.mp4", "kind": "video", "start": SAMPLES + 120_000, "end": SAMPLES + 240_000 });
        // The samples of a light are from the start of its chapter.
        let light = json!([[180_000, 360_000]]);
        let track = TRACKS[0].id;
        let times = json!({
            "language": "en", "markdown": "", "outlines": [],
            "captions": { "on": false, "size": "medium", "colors": "white-on-dark" },
            "music": { "track": track, "stems": [] },
            "chapters": [chapter(&json!([]), &json!([])), chapter(&json!([clip]), &light)],
        });
        let mut video = Video::open(&serde_json::to_vec(&times).unwrap()).unwrap();
        let stem =
            |at: i16| Take::new((0..90_001).map(|n| ((n * 37) % 9_000) as i16 + at).collect());
        let stems = (0..4).map(stem).collect();
        let bed = Bed::of(track, stems, Mix::DEFAULT, &Ducks::DEFAULT).unwrap();
        video.saved.bed(bed.clone());
        video.saved.rate(SAMPLE_RATE as u32).unwrap();
        // The sound waits for the scene, which has 1 byte.
        for request in video.saved.plan().start {
            video.saved.put(request.id, &[0]).unwrap();
        }
        let mut played = Vec::new();
        while let Some(piece) = video.saved.make().unwrap() {
            played.extend(piece.samples);
        }
        // The sound of the export: each chapter has its own times.
        let mix = |(index, spans, lights): (u32, Vec<Span>, Vec<Span>)| {
            let chapter = Chapter {
                sample_rate: SAMPLE_RATE,
                length: SAMPLES,
                index,
                count: 2,
                spans,
                lights,
                voices: vec![],
            };
            ChapterMix::new(&bed, &chapter).unwrap().mix(&[]).unwrap()
        };
        let clip = Span { start: 120_000, end: 240_000, kind: SpanKind::Speech };
        let light = Span { start: 180_000, end: 360_000, kind: SpanKind::Light };
        let mixes = [(0, vec![], vec![]), (1, vec![clip], vec![light])].map(mix);
        let want = join(&mixes.each_ref().map(|samples| Part { samples, length: SAMPLES }));
        let worst = played.iter().zip(&want).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(
            played.len() == want.len() && worst < 5e-5,
            "{} {} {worst}",
            played.len(),
            want.len()
        );
    }
}
