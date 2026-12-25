//! The check of the starts that `aula mix` gives: when each chapter and each paragraph of a video starts, for each of its
//! prebuilt voices (ADR 57).

use std::io;

use aula_cloud_build::Mixed;
use aula_contract::{Snapshot, SnapshotVideo, Starts};
use aula_site::snapshot::paragraphs;

/// Checks that the starts of each video of a build have the chapters and the paragraphs of its snapshot.
pub fn check(snapshot: &Snapshot, mixed: &Mixed) -> io::Result<()> {
    for video in &snapshot.videos {
        let counts = counts(video);
        let mix = mixed.videos.get(&video.id);
        if !mix.is_some_and(|mix| mix.starts.values().all(|starts| fits(starts, &counts))) {
            return Err(io::Error::other(format!("aula mix gave wrong times of {}", video.id)));
        }
    }
    Ok(())
}

/// The number of the paragraphs of each chapter of `video`.
fn counts(video: &SnapshotVideo) -> Vec<usize> {
    let mut counts = vec![0; video.chapters.len()];
    for (place, _) in paragraphs(video) {
        counts[place.chapter] += 1;
    }
    counts
}

/// Whether `starts` has a start for each chapter and for each of its paragraphs: `counts` has the number of
/// those of each chapter.
fn fits(starts: &Starts, counts: &[usize]) -> bool {
    starts.chapters.len() == counts.len()
        && starts.paragraphs.iter().map(Vec::len).eq(counts.iter().copied())
}
