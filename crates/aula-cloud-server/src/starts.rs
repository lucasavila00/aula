//! When each sentence of a video starts, for each of its prebuilt voices (ADR 57).
//!
//! `aula mix` drew each chapter against the real speech, so its times ([`VideoTimes`]) have the exact timeline of each
//! chapter, with each wait of the picture. The player shows the same timeline.

use std::collections::BTreeMap;
use std::io;

use aula_cloud_build::Mixed;
use aula_contract::{Snapshot, SnapshotVideo, VideoTimes};
use aula_site::catalog::SAMPLE_RATE;
use aula_site::snapshot::paragraphs;
use serde::{Deserialize, Serialize};

/// The starts of each video, by its id and the id of the voice.
pub type AllStarts = BTreeMap<String, BTreeMap<String, Starts>>;

/// When the parts of a video start with one voice, in seconds.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Starts {
    /// The start of each chapter.
    pub chapters: Vec<f64>,
    /// For each chapter: the start of each sentence.
    pub sentences: Vec<Vec<f64>>,
    /// The length of the video.
    pub end: f64,
}

/// The starts of each video of a build.
pub fn starts(snapshot: &Snapshot, mixed: &Mixed) -> io::Result<AllStarts> {
    let videos = snapshot.videos.iter().map(|video| {
        let wrong = || io::Error::other(format!("aula mix gave wrong times of {}", video.id));
        let voices = mixed.times.get(&video.id).ok_or_else(wrong)?.iter();
        let voices = voices.map(|(voice, (_, times))| {
            Ok((voice.clone(), starts_of(video, times).ok_or_else(wrong)?))
        });
        Ok((video.id.clone(), voices.collect::<io::Result<_>>()?))
    });
    videos.collect()
}

/// The starts of `video` with the times `times`. `None`: the two are not of one video.
fn starts_of(video: &SnapshotVideo, times: &VideoTimes) -> Option<Starts> {
    let seconds = |samples: u64| samples as f64 / f64::from(SAMPLE_RATE);
    let mut said = vec![0; video.chapters.len()];
    for (place, _) in paragraphs(video) {
        said[place.chapter] += 1;
    }
    let (title, chapters) = times.chapters.split_first()?;
    let mut at = u64::from(title.timeline.samples);
    let mut starts = Starts { chapters: Vec::new(), sentences: Vec::new(), end: 0.0 };
    for chapter in chapters {
        // The first cue of a chapter is its heading.
        let (_, cues) = chapter.timeline.cues.split_first()?;
        starts.chapters.push(seconds(at));
        let own = cues.iter().map(|cue| seconds(at + u64::from(cue.at)));
        starts.sentences.push(own.collect());
        at += u64::from(chapter.timeline.samples);
    }
    starts.end = seconds(at);
    let counts = starts.sentences.iter().map(Vec::len);
    counts.eq(said).then_some(starts)
}
