//! The names of the files of the speech in the asset cache.

use std::path::Path;
use std::sync::Arc;

use aula_contract::{NarrationLanguage, WordSounds};
use aula_narration::script::SpokenSentence;
use aula_narration::voice::{LiveVoice, Models};

/// With another name, all the speech is made again, and the speech of a server is paid again. A new version of the voice
/// changes these names, and no other change does.
#[test]
fn a_speech_and_its_measures_keep_their_names() {
    let voice = LiveVoice::new(
        NarrationLanguage::PtBr,
        "cache".into(),
        Arc::<Models>::default(),
        Arc::new(cached_dag::Disk::default()),
    );
    let sentence = |ipa, plain: &str, words: &[&str]| SpokenSentence {
        ipa,
        plain: plain.to_owned(),
        words: words.iter().map(|&word| word.to_owned()).collect(),
    };
    let sounds = WordSounds { word: 2, sounds: "ˈdʒejsõ".to_owned() };
    let one = sentence(vec![sounds], "Leia JSON.", &["Leia", "JSON."]);
    let speech =
        "cache/aula-speech/fdc4bad0a9569da5f3665ab1edb46141c92a176542c825a8dc841c3abdd6549d";
    assert_eq!(voice.speech_file(&one), Path::new(speech));
    let measured =
        "cache/aula-measured/fdc4bad0a9569da5f3665ab1edb46141c92a176542c825a8dc841c3abdd6549d";
    assert_eq!(voice.measured_file(&one), Path::new(measured));
}
