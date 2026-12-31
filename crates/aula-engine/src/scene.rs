//! `read-scene`: the layers of a scene file, read by crates/aula-scene, for the tests of the JS side. It allocates: not for
//! play.

use aula_scene::SceneView;
use aula_scene::binary::kind;

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{SceneKey, SceneLayer, SceneSegment};

/// The layers of the scene `bytes` from the bottom, or why it is not a scene of this build.
pub(crate) fn layers(bytes: &[u8]) -> Result<Vec<SceneLayer>, Diagnostic> {
    let scene = SceneView::new(bytes)
        .map_err(|message| crate::convert::err_code(message, None, "scene-error"))?;
    let paint_at = |at: u32| (at..at + 9).map(|k| scene.float(k)).collect::<Vec<f32>>();
    let segment = |i: u32| {
        let s = scene.segment(i);
        let paint = kind::paint_at(s.kind).map_or_else(Vec::new, |at| paint_at(s.data + at));
        let count = if s.kind == kind::KEYS { scene.word(s.data) } else { 0 };
        let keys = (0..count).map(|k| scene.key(s.data, k)).map(|key| SceneKey {
            at: key.at,
            step: key.step,
            x: scene.float(key.outline + 1),
            y: scene.float(key.outline + 2),
            paint: paint_at(key.paint),
        });
        SceneSegment { from: s.from, kind: s.kind, paint, keys: keys.collect() }
    };
    let layer = |i| {
        let l = scene.layer(i);
        let segments = (l.first..l.first + l.segments).map(segment).collect();
        SceneLayer { start: l.start, stop: l.stop, flags: l.flags, segments }
    };
    Ok((0..scene.layers()).map(layer).collect())
}
