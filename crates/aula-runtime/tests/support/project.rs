//! The files that each project has.

use serde_json::json;

/// The theme of a project.
pub const THEME: (&str, &str) = ("theme.ts", "export default {};\n");

/// The text of an `aula.json` with the videos `videos`: the `localId` and the chapters of each one. The first chapter is also the
/// thumbnail.
pub fn aula_json<C: AsRef<str>>(videos: &[(&str, &[C])]) -> String {
    let one = |(at, (local_id, chapters)): (usize, &(&str, &[C]))| {
        // 22 characters of base64url: 16 bytes.
        let link = format!("{at:0>21}A");
        let chapters: Vec<_> = chapters.iter().map(AsRef::as_ref).collect();
        let thumbnail = chapters.first().unwrap_or(&"index.ts");
        json!({ "localId": local_id, "linkId": link, "title": local_id, "music": false, "thumbnail": thumbnail, "chapters": chapters })
    };
    let videos: Vec<_> = videos.iter().enumerate().map(one).collect();
    let playlist = json!({ "id": "all", "title": "All", "videos": videos });
    json!({ "language": "en", "theme": "theme.ts", "title": "All", "playlists": [playlist] })
        .to_string()
}
