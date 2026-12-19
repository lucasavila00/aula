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

#[cfg(test)]
mod tests;
