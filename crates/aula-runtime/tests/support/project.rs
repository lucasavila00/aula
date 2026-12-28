//! The files that each project has.

/// The files of a project of one video, `v`: its theme and its thumbnail are `index.ts`.
pub const PROJECT: [(&str, &str); 2] = [
    (
        "aula.json",
        r#"{ "theme": "./theme.ts", "language": "en", "title": "All", "playlists": [{ "id": "all", "title": "All", "videos": [{ "id": "v", "title": "V", "music": false, "theme": "index.ts", "thumbnail": "index.ts", "chapters": [] }] }] }"#,
    ),
    ("theme.ts", "export default {};\n"),
];
