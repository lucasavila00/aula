//! When each sentence of a video starts, for each voice that the build prepared (ADR 57).
//!
//! The snapshot has the predicted times, and the times of the speech ([`VideoTimes`]) have the length of the real speech
//! of each sentence. The real
//! length of a cue is the sum of its sentences and of the silence between them. A cue that is longer than its
//! prediction moves all that comes after it:
//!
//! > start = predicted start + the sum of (real length - predicted length) of the cues before it
//!
//! No code of the video runs. The sum does not know that the narration of a very fast voice waits for a move of the
//! picture.

use std::collections::BTreeMap;
use std::io;

use aula_contract::{BuildBuilt, BuildCue, SnapshotVideo, VideoTimes};
use aula_site::catalog::SAMPLE_RATE;
use aula_site::snapshot::paragraphs;
use serde::{Deserialize, Serialize};

/// The times of the speech of each video, by its id and the id of the voice.
pub type AllTimes = BTreeMap<String, BTreeMap<String, VideoTimes>>;
/// The starts of each video, by its id and the id of the voice.
pub type AllStarts = BTreeMap<String, BTreeMap<String, Starts>>;

/// When the parts of a video start with one voice and the pauses of the video, in seconds.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Starts {
    /// The start of each chapter.
    pub chapters: Vec<f64>,
    /// For each chapter: the start of each sentence.
    pub sentences: Vec<Vec<f64>>,
    /// The length of the video.
    pub end: f64,
}

/// The starts of each video of a build, from the times of its speech.
pub fn starts(metadata: &BuildBuilt, times: &AllTimes) -> io::Result<AllStarts> {
    let videos = metadata.snapshot.videos.iter().map(|video| {
        let wrong = || io::Error::other(format!("the metadata has wrong times of {}", video.id));
        let cues: Vec<_> = metadata.cues.iter().filter(|cue| cue.video == video.id).collect();
        let voices = times.get(&video.id).ok_or_else(wrong)?.iter().map(|(voice, times)| {
            let mut samples = times.sentences.iter().map(|sentence| sentence.samples);
            let length = |cue: &BuildCue| {
                let gaps = cue.gap * cue.sentences.len().saturating_sub(1) as f64;
                cue.sentences.iter().try_fold(gaps, |sum, _| Some(sum + seconds(samples.next()?)))
            };
            Ok((voice.clone(), starts_of(video, &cues, length).ok_or_else(wrong)?))
        });
        Ok((video.id.clone(), voices.collect::<io::Result<_>>()?))
    });
    videos.collect()
}

/// The length of `samples` samples of speech.
fn seconds(samples: u32) -> f64 {
    f64::from(samples) / f64::from(SAMPLE_RATE)
}

/// The starts of `video` when the speech of a cue has the length `length`, which gets each cue one time, in order.
/// `None`: the times of the snapshot and the cues are not of one video.
fn starts_of(
    video: &SnapshotVideo,
    cues: &[&BuildCue],
    mut length: impl FnMut(&BuildCue) -> Option<f64>,
) -> Option<Starts> {
    let sentences = paragraphs(video);
    let mut starts = Starts { chapters: Vec::new(), sentences: Vec::new(), end: 0.0 };
    // The predicted start of the part, and how much later it is with the voice.
    let (mut at, mut later) = (0.0, 0.0);
    let parts = std::iter::once(Some(video.title_seconds))
        .chain(video.chapters.iter().map(|chapter| chapter.seconds));
    for (part, seconds) in (0..).zip(parts) {
        let seconds = seconds?;
        let said = sentences.iter().filter(|(place, _)| place.chapter + 1 == part);
        let mut said = said.map(|(place, _)| place.seconds);
        let mut own = Vec::new();
        let start = at + later;
        // The first cue of a part is its title.
        for (index, cue) in
            cues.iter().filter(|cue| cue.chapter_number as usize == part).enumerate()
        {
            if index > 0 {
                let seconds = said.next()??;
                own.push(at + seconds + later);
            }
            later += length(cue)? - cue.seconds;
        }
        if said.next().is_some() {
            return None;
        }
        if part > 0 {
            starts.chapters.push(start);
            starts.sentences.push(own);
        }
        at += seconds;
    }
    starts.end = at + later;
    Some(starts)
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
        let cue = |chapter_number: u32, word: &str| {
            let sentences = json!([{ "plain": word, "words": [word] }]);
            let cue = json!({ "video": "one", "chapterNumber": chapter_number, "seconds": 1, "gap": 0, "sentences": sentences });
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
            Some(match cue.sentences[0].plain.as_str() {
                "title" => 1.5,
                "x" => 0.75,
                _ => 1.0,
            })
        };
        let starts = starts_of(&video, &cues, real).unwrap();
        let expected = Starts {
            chapters: vec![3.5, 13.25],
            sentences: vec![vec![5.5, 9.25], vec![15.25]],
            end: 23.0,
        };
        assert_eq!(starts, expected);
        assert_eq!(starts_of(&video, &cues[..5], real), None);
    }
}
