//! The waits of a chapter that ran, for the tests that look at them.

use aula_stage::Chapter;
use aula_timing::narration::Narration;

/// Where `narration` waits in its timeline: the audio sample, and the samples that it waits. A wait after
/// the last speech is at the end of the narration.
pub fn waits(chapter: &Chapter, narration: &Narration) -> Vec<(i64, i64)> {
    let timeline = chapter.timeline();
    let speech = narration.cues.iter().zip(&timeline.cues).flat_map(|(cue, place)| {
        place.pieces.iter().map(|piece| (cue.speech_start + piece.from, piece.at))
    });
    let end = (narration.end, timeline.narration.end);
    let mut waited = 0;
    let mut waits = vec![];
    for (sample, at) in speech.chain([end]) {
        let samples = at - sample - waited;
        if samples > 0 {
            waits.push((sample, samples));
            waited += samples;
        }
    }
    waits
}
