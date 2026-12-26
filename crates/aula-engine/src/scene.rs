//! `read-scene`: the layers, the words and the outlines of a scene file, read by
//! crates/aula-scene, for the checks and the tests of the JS side. It allocates: not for play.

use aula_scene::SceneView;
use aula_scene::binary::{self, kind};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{
    SceneKey, SceneLayer, SceneParts, SceneSegment,
};

/// The parts of the scene `bytes`, or why it is not a scene of this build.
pub(crate) fn parts(bytes: &[u8]) -> Result<SceneParts, Diagnostic> {
    let scene = SceneView::new(bytes)
        .map_err(|message| crate::convert::err_code(message, None, "scene-error"))?;
    let key = |i: u32| {
        let k = scene.key(i);
        SceneKey { time: k.time, hold: k.hold, value: k.value }
    };
    let segment = |i: u32| {
        let s = scene.segment(i);
        let paint = kind::paint_at(s.kind)
            .map_or_else(Vec::new, |at| (0..9).map(|k| scene.float(s.data + at + k)).collect());
        let (flags, tracks) = if s.kind == kind::RAW {
            let (flags, tracks) = scene.tracks(s.data);
            (
                flags,
                tracks.iter().map(|t| (t.first..t.first + t.count).map(key).collect()).collect(),
            )
        } else {
            (0, Vec::new())
        };
        SceneSegment { from: s.from, kind: s.kind, data: s.data, paint, flags, tracks }
    };
    let layers = (0..scene.layers())
        .map(|i| {
            let l = scene.layer(i);
            let segments = (l.first..l.first + l.segments).map(segment).collect();
            let parent = (l.parent != binary::NO_LOOP).then_some(l.parent);
            let (start, stop) = (l.start, l.stop);
            SceneLayer { start, stop, flags: l.flags, extra: l.extra, parent, segments }
        })
        .collect();
    let words =
        scene.words_bytes().as_chunks::<4>().0.iter().map(|w| u32::from_le_bytes(*w)).collect();
    let outlines = (0..scene.outlines()).map(|id| scene.outline(id)).collect();
    Ok(SceneParts { layers, words, outlines })
}
