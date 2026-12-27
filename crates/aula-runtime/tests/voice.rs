//! What the asset cache keeps of the voice. The files of the models here are not models.

mod support;

use std::collections::BTreeMap;
use std::fs;

use aula_command::{Command, CommandName};
use aula_contract::{MissingSpeech, NarrationLanguage, SpeechKey, SpokenSentence};
use aula_narration::speech::SentenceSpeech;
use aula_narration::stored::{Cache, bytes, hash};
use aula_runtime::Folders;
use aula_site::catalog::voice_files;
use aula_site::text_models::text_model;

/// The speech of a kept sentence is read, and no model runs. The model must speak another sentence, and its file is not a
/// model.
#[test]
fn a_kept_sentence_is_not_made_again() {
    let open = tempfile::tempdir().unwrap();
    let folder = open.path().canonicalize().unwrap();
    let (voice, language) = ("aula/george", NarrationLanguage::En);
    let missing = |text: &str| {
        let sentence = SpokenSentence { words: vec![text.to_owned()], plain: text.to_owned() };
        let hash = hash(voice, language, &sentence).unwrap();
        let key = SpeechKey { cache: 0, language, sentence, voice: voice.to_owned() };
        MissingSpeech { hash, key }
    };
    let kept = missing("Hi.");
    let speech = SentenceSpeech { samples: vec![0.0, 1.0], words: vec![1] };
    let cache = Cache { folder: &folder, version: "1.0.0", language };
    let file = cache.speech(&kept.key.sentence).unwrap();
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, bytes(&speech)).unwrap();
    for model in [&text_model(language)[0], &voice_files(language)[0]] {
        let place = folder.join(&model.sha256).join(&model.name);
        fs::create_dir_all(place.parent().unwrap()).unwrap();
        fs::write(place, "no model").unwrap();
    }
    let text = |path: &std::path::Path| path.to_string_lossy().into_owned();
    let narrate = |one: &MissingSpeech| {
        let list = folder.join("list.json");
        fs::write(&list, serde_json::to_vec(&[one]).unwrap()).unwrap();
        let command = Command {
            name: CommandName::Narrate,
            positional: vec![text(&list), text(&folder.join("out"))],
            narrator_url: Some("http://127.0.0.1:9".to_owned()),
            ..support::command()
        };
        let (mut host, output) = support::host(Folders::open([&folder]).unwrap());
        host.variables.insert("AULA_CACHE".to_owned(), text(&folder));
        let modules = BTreeMap::new();
        let ran = support::program(&modules).run(&command, host).unwrap();
        (ran, output.stdout.take(), output.stderr.take())
    };
    let done = (0, "aula narrate: 1 sentence\n".to_owned(), String::new());
    assert_eq!(narrate(&kept), done);
    assert_eq!(fs::read(folder.join("out").join(&kept.hash)).unwrap(), bytes(&speech));
    let (code, _, error) = narrate(&missing("Ho."));
    assert_eq!(code, 1);
    assert!(error.contains("the G2P model is truncated in its header"), "{error}");
}
