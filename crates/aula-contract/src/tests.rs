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
            "phonon/zoey",
            "1",
            "0fb52de0c31a3fe87a056b3529ec3ff9a3dd8107785e1fcad77b2e49fc943d76",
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
