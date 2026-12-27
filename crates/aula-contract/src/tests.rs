use super::*;

/// The expected values are of `JSON.stringify` in JavaScript. A new value here gives each sentence of each
/// store a new name: all speech is made again.
#[test]
fn the_name_of_speech_is_the_hash_of_its_json_in_javascript() {
    for (language, voice, version, hash) in [
        (
            "en",
            "aula/george",
            "1",
            "bd703b6049ff4c5139a0787216a0898b6a6b14768855fefd329058a1c70206e8",
        ),
        (
            "en",
            "aula/george",
            "2",
            "0fdf190cb720a55712a1c54f5e6ed082bb7718ccadf7552c14385b0e5f48f9d1",
        ),
        (
            "en",
            "acme/zoey",
            "1",
            "907995ab64ab9b7f8e114b6c792c75c4e1705a0f857c17780af9eb27f4518379",
        ),
        (
            "es",
            "aula/dora-es",
            "1",
            "9ee537a73a3a5556d185ea95a2b8cea4eac17a9dbf73deabbde5dea647d0a55c",
        ),
        (
            "pt-BR",
            "aula/dora-pt",
            "1",
            "563ef0cf5277d972a93f8c81158055d6d0b5028b99b3250e52f876fe9e2aa80f",
        ),
    ] {
        let text = r#"{"language":"LANGUAGE","sentence":{"plain":"ação 日本 😀 \"a\\b\"\t","words":["ação","[日本](/aˈb/)","😀"]},"version":"VERSION","voice":"VOICE"}"#;
        let text = text.replace("LANGUAGE", language).replace("VOICE", voice);
        let key: SpeechKey = serde_json::from_str(&text.replace("VERSION", version)).unwrap();
        assert_eq!(speech_hash(&key), hash, "{language} {voice} {version}");
    }
}

#[test]
fn a_video_of_a_server_has_only_the_known_kinds_of_file() {
    for (name, kind) in [
        ("ab", Some("application/octet-stream")),
        ("ab.svg", Some("image/svg+xml")),
        ("ab.png", Some("image/png")),
        ("ab.mp4", Some("video/mp4")),
        ("ab.html", None),
        ("ab.js", None),
        ("ab.json", None),
        ("ab.svg.xml", None),
        ("ab.", None),
    ] {
        assert_eq!(file_type(name), kind, "{name}");
    }
}
