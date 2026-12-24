//! When each sentence of a video starts, for each voice that the build prepared (ADR 57).
//!
//! The snapshot has the predicted times, and the file of each sentence has the length of its real speech. The real
//! length of a cue is the sum of its files and of the silence between them. A cue that is longer than its
//! prediction moves all that comes after it:
//!
//! > start = predicted start + the sum of (real length - predicted length) of the cues before it
//!
//! No code of the video runs. The sum does not know that the narration of a very fast voice waits for a move of the
//! picture.

use std::collections::BTreeMap;
use std::io::{self, Read as _};

use aula_contract::{BuildBuilt, BuildCue, SPEECH_START, SnapshotVideo};
use aula_site::catalog::SAMPLE_RATE;
use aula_site::snapshot::paragraphs;
use serde::{Deserialize, Serialize};

use crate::files::Files;
use crate::making::speech_file;

/// The starts of each video, by its id and the id of the voice.
pub type AllStarts = BTreeMap<String, BTreeMap<String, Starts>>;

/// When the parts of a video start with one voice and the pauses of the video, in seconds.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Starts {
    /// Each chapter.
    pub chapters: Vec<f64>,
    /// Each sentence of each chapter.
    pub sentences: Vec<Vec<f64>>,
    /// The end of the video.
    pub end: f64,
}

/// The starts of each video of a build whose audio is in the store. It blocks its thread.
pub fn starts(files: &Files, metadata: &BuildBuilt) -> io::Result<AllStarts> {
    let videos = metadata.snapshot.videos.iter().map(|video| {
        let wrong = || io::Error::other(format!("the metadata has wrong times of {}", video.id));
        let known = metadata.videos.iter().find(|one| one.id == video.id).ok_or_else(wrong)?;
        let cues: Vec<_> = metadata.cues.iter().filter(|cue| cue.video == video.id).collect();
        let voices = known.pre_narrators.iter().map(|voice| {
            let length = |cue: &BuildCue| {
                let gaps = cue.gap * cue.sentences.len().saturating_sub(1) as f64;
                cue.sentences.iter().try_fold(gaps, |sum, sentence| {
                    let speech = metadata.speech(voice, sentence).ok_or_else(wrong)?;
                    Ok(sum + length(files, &speech.hash)?)
                })
            };
            Ok((voice.clone(), starts_of(video, &cues, length)?.ok_or_else(wrong)?))
        });
        Ok((video.id.clone(), voices.collect::<io::Result<_>>()?))
    });
    videos.collect()
}

/// The starts of `video` when the speech of a cue has the length `length`. `None`: the times of the snapshot and
/// the cues are not of one video.
fn starts_of(
    video: &SnapshotVideo,
    cues: &[&BuildCue],
    length: impl Fn(&BuildCue) -> io::Result<f64>,
) -> io::Result<Option<Starts>> {
    let sentences = paragraphs(video);
    let mut starts = Starts { chapters: Vec::new(), sentences: Vec::new(), end: 0.0 };
    // The predicted start of the part, and how much later it is with the voice.
    let (mut at, mut later) = (0.0, 0.0);
    let parts = std::iter::once(Some(video.title_seconds))
        .chain(video.chapters.iter().map(|chapter| chapter.seconds));
    for (part, seconds) in (0..).zip(parts) {
        let Some(seconds) = seconds else { return Ok(None) };
        let said = sentences.iter().filter(|(place, _)| place.chapter + 1 == part);
        let mut said = said.map(|(place, _)| place.seconds);
        let mut own = Vec::new();
        let start = at + later;
        // The first cue of a part is its title.
        for (index, cue) in cues.iter().filter(|cue| cue.chapter as usize == part).enumerate() {
            if index > 0 {
                let Some(Some(seconds)) = said.next() else { return Ok(None) };
                own.push(at + seconds + later);
            }
            later += length(cue)? - cue.seconds;
        }
        if said.next().is_some() {
            return Ok(None);
        }
        if part > 0 {
            starts.chapters.push(start);
            starts.sentences.push(own);
        }
        at += seconds;
    }
    starts.end = at + later;
    Ok(Some(starts))
}

/// The clock at the start of a file of speech.
#[derive(Deserialize)]
struct Clock {
    samples: u32,
}

/// The length of the speech `hash` in seconds. The form of its file is at [`SPEECH_START`].
fn length(files: &Files, hash: &str) -> io::Result<f64> {
    let wrong = || io::Error::other(format!("the speech {hash} is wrong"));
    let mut file = files.read(&speech_file(hash))?.ok_or_else(wrong)?;
    let mut head = [0; 12];
    file.read_exact(&mut head)?;
    let Some(size) = head.strip_prefix(SPEECH_START).and_then(|size| size.try_into().ok()) else {
        return Err(wrong());
    };
    let clock = file.take(u32::from_le_bytes(size).into());
    let Clock { samples } = serde_json::from_reader(io::BufReader::new(clock))?;
    Ok(f64::from(samples) / f64::from(SAMPLE_RATE))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_longer_cue_moves_all_that_comes_after_it() {
        let say = |seconds| json!({ "kind": "paragraph", "seconds": seconds, "text": "" });
        let said = |seconds| json!({ "kind": "say", "seconds": seconds, "text": "Words." });
        let chapter = |id: &str, items| json!({ "id": id, "heading": id, "fingerprint": "", "picture": "", "seconds": 10, "items": items });
        let video = json!({ "id": "one", "title": "One", "head": "", "titleSeconds": 3, "chapters": [
            chapter("a", json!([say(2), said(2), say(6), said(6)])),
            chapter("b", json!([say(2), said(2)])),
        ] });
        let video: SnapshotVideo = serde_json::from_value(video).unwrap();
        let cue = |chapter: u32, word: &str| {
            let sentences = json!([{ "plain": word, "words": [word] }]);
            let cue = json!({ "video": "one", "chapter": chapter, "seconds": 1, "gap": 0, "sentences": sentences });
            serde_json::from_value::<BuildCue>(cue).unwrap()
        };
        let cues = [
            cue(0, "title"),
            cue(1, "head"),
            cue(1, "x"),
            cue(1, "y"),
            cue(2, "head"),
            cue(2, "x"),
        ];
        let cues: Vec<_> = cues.iter().collect();
        // Each cue has a predicted length of 1 s.
        let real = |cue: &BuildCue| {
            Ok(match cue.sentences[0].plain.as_str() {
                "title" => 1.5,
                "x" => 0.75,
                _ => 1.0,
            })
        };
        let starts = starts_of(&video, &cues, real).unwrap().unwrap();
        let expected = Starts {
            chapters: vec![3.5, 13.25],
            sentences: vec![vec![5.5, 9.25], vec![15.25]],
            end: 23.0,
        };
        assert_eq!(starts, expected);
        assert_eq!(starts_of(&video, &cues[..5], real).unwrap(), None);
    }
}
