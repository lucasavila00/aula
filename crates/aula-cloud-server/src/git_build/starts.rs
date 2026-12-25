//! The check of the starts that `aula mix` gives: when each chapter and each sentence of a video starts, for each of its
//! prebuilt voices (ADR 57).

use std::io;

use aula_cloud_build::Mixed;
use aula_contract::{Snapshot, SnapshotVideo, Starts};
use aula_site::snapshot::paragraphs;

/// Checks that the starts of each video of a build have the chapters and the sentences of its snapshot.
pub fn check(snapshot: &Snapshot, mixed: &Mixed) -> io::Result<()> {
    for video in &snapshot.videos {
        let sentences = sentences(video);
        let mix = mixed.videos.get(&video.id);
        if !mix.is_some_and(|mix| mix.starts.values().all(|starts| fits(starts, &sentences))) {
            return Err(io::Error::other(format!("aula mix gave wrong times of {}", video.id)));
        }
    }
    Ok(())
}

/// The number of the sentences of each chapter of `video`.
fn sentences(video: &SnapshotVideo) -> Vec<usize> {
    let mut sentences = vec![0; video.chapters.len()];
    for (place, _) in paragraphs(video) {
        sentences[place.chapter] += 1;
    }
    sentences
}

/// Whether `starts` has a start for each chapter and for each of its `sentences`.
fn fits(starts: &Starts, sentences: &[usize]) -> bool {
    starts.chapters.len() == sentences.len()
        && starts.sentences.iter().map(Vec::len).eq(sentences.iter().copied())
}
