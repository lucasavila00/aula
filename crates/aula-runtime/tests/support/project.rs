//! The files that each project has.

/// The files of a project whose entry module is `index.ts`.
pub const PROJECT: [(&str, &str); 2] = [
    ("aula.json", r#"{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }"#),
    ("theme.ts", "export default {};\n"),
];
