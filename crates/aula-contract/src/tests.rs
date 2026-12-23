use super::*;

/// The expected values are of Node: the SHA-256 of `JSON.stringify({ key, voice })`.
#[test]
fn the_hash_of_a_cue_is_that_of_its_json_in_javascript() {
    for (language, voice, pause, hash) in [
        (
            "en",
            Some("aula/george"),
            "0.5",
            "8fae9df720bfaa29e143d75a893b82647a16a14d60aa083efa577e24a2c53d21",
        ),
        (
            "en",
            Some("aula/george"),
            "1",
            "dcdef9ff059a3ac89db3f6e4351e878f1e841709c812bc6f6d86f8adaf2cc80a",
        ),
        (
            "en",
            Some("aula/george"),
            "0",
            "15ca7705687df2604d2af302b0c3d7aec94bb423d2bb6579dc3c6590a2680bb6",
        ),
        (
            "en",
            Some("aula/george"),
            "0.000001",
            "96d3581f2cdb38f9db6070a63e88921f429bf7bc8b5d7f8435be66dfc85be568",
        ),
        (
            "en",
            Some("aula/george"),
            "1.0",
            "dcdef9ff059a3ac89db3f6e4351e878f1e841709c812bc6f6d86f8adaf2cc80a",
        ),
        (
            "en",
            Some("aula/george"),
            "-0",
            "15ca7705687df2604d2af302b0c3d7aec94bb423d2bb6579dc3c6590a2680bb6",
        ),
        (
            "en",
            Some("aula/george"),
            "100000000000000000000",
            "2fb30285691d0d67d90256ec683e4d2487b2a0697e9094284834347e1f606554",
        ),
        (
            "en",
            Some("aula/george"),
            "1e21",
            "e1fc29757cab35315913888cf90e273c055979a4a108e7118859d37262ddb086",
        ),
        (
            "en",
            Some("aula/george"),
            "0.10001370000000001",
            "4b0b338f2c5c3ac40546e9ebac1444be8f5e674c609682e81452a7e44f90b21c",
        ),
        (
            "es",
            Some("aula/dora"),
            "0.5",
            "a571c2e23948af3db09539e5f9219842bfd1061ca97d6d767a1e1221fe58a04b",
        ),
        (
            "pt-br",
            Some("aula/dora"),
            "0.5",
            "27324288bae36f0f5cc68ec497e31e193a5943ca64681a0c8c38c9b424a23b86",
        ),
        ("en", None, "0.5", "2421b1ec88e47a9096b9f4195ab67eeebadf43548cc696c87fb6d285d01e725e"),
    ] {
        let text = r#"{"build":"b1","language":"LANGUAGE","plain":["ação 日本 😀","\"a\\b\"\t"],"sentencePause":PAUSE,"sentences":[0,1],"words":["ação 日本 😀","ab"]}"#;
        let text = text.replace("LANGUAGE", language).replace("PAUSE", pause);
        let key: BuildCueKey = serde_json::from_str(&text).unwrap();
        assert_eq!(cue_hash(&key, voice), hash, "{language} {voice:?} {pause}");
    }
}
