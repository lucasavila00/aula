use super::*;

/// The expected values are of `JSON.stringify` in JavaScript. A new value here gives each sentence of each
/// store a new name: all speech is made again.
#[test]
fn the_name_of_speech_is_the_hash_of_its_json_in_javascript() {
    for (language, voice, cache, hash) in [
        (
            "en",
            "aula/george",
            1,
            "084e93cc6cf15b3e0ec4a949e075c11c7608bdd3cf4a2d84db1b71b33b885a1d",
        ),
        (
            "en",
            "aula/george",
            2,
            "8137a99ed194a70df98f972fa96d99298c18b5a92e0898f7289bf400f51615d1",
        ),
        (
            "en",
            "phonon/zoey",
            1,
            "cf18c25295fb468186056e54699273fd0e0789d131f38c7fc1a9df874b3efcc0",
        ),
        (
            "es",
            "aula/dora-es",
            1,
            "f32be9dc1059204aebea49875e07dddfaeeeee87f703509b1bc1668a47ef0ae2",
        ),
        (
            "pt-BR",
            "aula/dora-pt",
            1,
            "aa66e31260cfefa4545db4defe25bc54e997ef6057c843948a75fa6815f605a5",
        ),
    ] {
        let text = r#"{"cache":CACHE,"language":"LANGUAGE","sentence":{"plain":"ação 日本 😀 \"a\\b\"\t","words":["ação","[日本](/aˈb/)","😀"]},"voice":"VOICE"}"#;
        let text = text.replace("LANGUAGE", language).replace("VOICE", voice);
        let key: SpeechKey =
            serde_json::from_str(&text.replace("CACHE", &format!("{cache}"))).unwrap();
        assert_eq!(speech_hash(&key), hash, "{language} {voice} {cache}");
    }
}
