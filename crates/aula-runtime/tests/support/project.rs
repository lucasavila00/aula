//! The files that each project has.

/// The files of a project of one video, `v`, whose module is `index.ts`.
pub const PROJECT: [(&str, &str); 2] = [
    (
        "aula.json",
        r#"{ "theme": "./theme.ts", "language": "en", "title": "All", "playlists": [{ "id": "all", "title": "All", "videos": [{ "id": "v", "module": "./index.ts" }] }] }"#,
    ),
    ("theme.ts", "export default {};\n"),
];
