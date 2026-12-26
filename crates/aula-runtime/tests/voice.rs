//! What the asset cache keeps of the voice. The files of the models here are not models.

mod support;

use std::collections::BTreeMap;
use std::path::Path;
use std::{env, fs, process};

use aula_contract::{NarrationLanguage, SpokenSentence};
use aula_narration::cue::MeasuredCue;
use aula_narration::speech::{SentenceSpeech, SentenceTime};
use aula_narration::stored::{Cache, Stored};
use aula_runtime::Folders;
use aula_site::catalog::voice_files;
use aula_site::text_models::text_model;

fn keep(path: &Path, value: &impl Stored) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, value.to_bytes()).unwrap();
}

/// A kept speech, a kept time and a kept cue are read, and no model runs. Another pause is another file:
/// then the model must speak, and its file is not a model.
#[test]
fn a_kept_sentence_is_not_made_again() {
    let folder = env::temp_dir().join(format!("aula-runtime-voice-{}", process::id()));
    let cache = Cache { folder: &folder, version: "1.0.0", language: NarrationLanguage::En };
    let sentence = SpokenSentence { words: vec!["Hi.".to_owned()], plain: "Hi.".to_owned() };
    keep(
        &cache.speech(&sentence).unwrap(),
        &SentenceSpeech { samples: vec![0.0, 1.0], words: vec![1] },
    );
    let time = SentenceTime::Spoken { samples: 9, words: vec![4], spoken: 1 };
    keep(&cache.time(&sentence).unwrap(), &time);
    let measured = MeasuredCue {
        samples: 7,
        words: vec![3],
        sentences: vec![0],
        gap: 2,
        loudness: -20.5,
        speech: vec![],
    };
    keep(&cache.measured(std::slice::from_ref(&sentence), 0.5).unwrap(), &measured);
    for model in [&text_model(NarrationLanguage::En)[0], &voice_files(NarrationLanguage::En)[0]] {
        let place = folder.join(&model.sha256).join(&model.name);
        fs::create_dir_all(place.parent().unwrap()).unwrap();
        fs::write(place, "no model").unwrap();
    }
    let main = "export async function run(command, host) {
         const { speak, measure, predict } = host.voice;
         const call = { language: 'en' };
         const sentence = { words: ['Hi.'], plain: 'Hi.' };
         const text = ({ right, left }) => right == null ? left?.message ?? 'null' : JSON.stringify(right);
         const speech = (await speak(call, sentence)).right;
         host.stdout([
             `${speech.samples.constructor.name} ${[...speech.samples]} ${speech.words}`,
             text(await predict(call, [sentence, sentence], 0)),
             text(await predict(call, [], 0)),
             text(await measure(call, [sentence], 0.5)),
             text(await measure(call, [sentence], 1)),
         ].join('\\n'));
         return 0;
    }";
    let files = Folders::open([folder.as_path()]).unwrap();
    let (mut host, output) = support::host(files);
    host.variables.insert("AULA_CACHE".to_owned(), folder.to_string_lossy().into_owned());
    let modules = BTreeMap::from([("main.js".to_owned(), main.to_owned().into())]);
    let ran = support::program(&modules).run(&support::command(), host);
    fs::remove_dir_all(&folder).unwrap();
    assert_eq!(ran, Ok(0));
    let text = output.stdout.take();
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines[0], "Float32Array 0,1 1");
    assert!(lines[1].contains(r#""spoken":2"#), "{text}");
    assert_eq!(lines[2], "null");
    assert_eq!(lines[3], serde_json::to_string(&measured).unwrap());
    assert_eq!(lines[4], "the G2P model is truncated in its header");
}
