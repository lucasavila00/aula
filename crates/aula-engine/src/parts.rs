//! The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and
//! the bundler splits the code at each. The page imports the entry of the bundle to list the
//! videos and draw the thumbnails, so no chapter module may load with the entry or with the file
//! of another lazy part (a thumbnail). The host reads the graph from the bundler's metafile.

use std::collections::HashSet;

use aula_diagnostic as d;

use crate::bindings::aula::engine::types::{Diagnostic, Location};
use crate::bindings::exports::aula::engine::engine::{BundleGraph, BundleVideo};

/// The error `chapter-static-import` of each of `videos` (see `static-chapters` in the WIT).
pub(crate) fn static_chapters(graph: &BundleGraph, videos: &[BundleVideo]) -> Vec<Vec<Diagnostic>> {
    let chapters: HashSet<&str> =
        videos.iter().flat_map(|v| v.chapters.iter().map(|c| c.file.as_str())).collect();
    let loaded: HashSet<&str> = graph
        .parts
        .iter()
        .filter(|part| part.module.as_deref().is_none_or(|m| !chapters.contains(m)))
        .flat_map(|part| part.loads.iter().map(String::as_str))
        .collect();
    videos
        .iter()
        .map(|video| {
            video
                .chapters
                .iter()
                .filter(|place| loaded.contains(place.file.as_str()))
                .map(|place| static_chapter(graph, video, place))
                .collect()
        })
        .collect()
}

/// The error `chapter-static-import` of the chapter at `place`: a module that loads with the
/// entry imports it with an `import` statement.
fn static_chapter(graph: &BundleGraph, video: &BundleVideo, place: &Location) -> Diagnostic {
    let importers: Vec<&str> = graph
        .imports
        .iter()
        .filter(|m| m.imports.contains(&place.file))
        .map(|m| m.module.as_str())
        .collect();
    let by = if importers.is_empty() {
        "an import statement".to_string()
    } else {
        format!("an import statement in {}", importers.join(", "))
    };
    crate::convert::diagnostic(
        &d::Diagnostic::error(format!(
            "video {}: the chapter module {} loads with the entry of the site: {by} imports it",
            video.id, place.file
        ))
        .code("chapter-static-import")
        .at(crate::convert::place(place))
        .hint(format!(
            "write chapters: [() => import(\"{}\")], and import the chapter nowhere else",
            relative_to(&video.file, &place.file)
        )),
    )
}

/// The path of `file` from the folder of `from` (two paths from the repository), as an import writes it.
fn relative_to(from: &str, file: &str) -> String {
    let mut folder: Vec<&str> = from.split('/').collect();
    folder.pop();
    let parts: Vec<&str> = file.split('/').collect();
    let mut same = 0;
    while same < folder.len() && same + 1 < parts.len() && folder[same] == parts[same] {
        same += 1;
    }
    let up = folder.len() - same;
    let start = if up == 0 { "./".to_string() } else { "../".repeat(up) };
    format!("{start}{}", parts[same..].join("/"))
}

/// The findings of the lazy parts of one video (`part-findings`): `parts` from its bundle at
/// `tree_root`, `module` and `scene` of its thumbnail at `host_repository`, all named from
/// `folder`.
/// The thumbnail findings come first: the module's when it has any, else the scene's; then
/// `parts`.
pub(crate) fn part_findings(
    parts: Vec<Diagnostic>,
    module: Vec<Diagnostic>,
    scene: Vec<Diagnostic>,
    tree_root: &str,
    host_repository: &str,
    folder: &str,
) -> Vec<Diagnostic> {
    let named = |d: Diagnostic, base: &str| -> Diagnostic {
        let mut x = crate::convert::from_wit(d);
        if let Some(at) = &x.location {
            let full = crate::paths::resolve(base, &at.file);
            let file = crate::paths::relative(folder, &full);
            x.location = Some(d::Location::new(file, at.line, at.col));
        }
        crate::convert::diagnostic(&x)
    };
    let parts: Vec<Diagnostic> = parts.into_iter().map(|d| named(d, tree_root)).collect();
    let module: Vec<Diagnostic> = module.into_iter().map(|d| named(d, host_repository)).collect();
    let scene: Vec<Diagnostic> = scene.into_iter().map(|d| named(d, host_repository)).collect();
    let mut out = if !module.is_empty() {
        module
    } else if !scene.is_empty() {
        scene
    } else {
        Vec::new()
    };
    out.extend(parts);
    out
}

#[cfg(test)]
mod tests;
