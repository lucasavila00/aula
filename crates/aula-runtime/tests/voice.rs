//! What the asset cache keeps of the voice. No test here reads a model: the files of the models are not there.

#[path = "support/runs.rs"]
mod runs;
mod support;

use std::path::Path;
use std::{env, fs, process};

use aula_contract::{NarrationLanguage, SpokenSentence};
use aula_narration::cue::MeasuredCue;
use aula_narration::speech::{Guess, SentenceSpeech, SentenceTime};
use aula_narration::stored::{Cache, Stored};
use aula_runtime::Folders;
use runs::text_in;

fn keep(path: &Path, value: &impl Stored) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, value.to_bytes()).unwrap();
}

/// A kept speech, a kept time and a kept cue are read, and no model runs. Another version of aula, or another pause, is
/// another file: then the model must speak, and its file is not there.
#[test]
fn a_kept_sentence_is_not_made_again() {
    let folder = env::temp_dir().join(format!("aula-runtime-voice-{}", process::id()));
    let cache = Cache { folder: &folder, version: "1.0.0", language: NarrationLanguage::En };
    let sentence = SpokenSentence { words: vec!["Hi.".to_owned()], plain: "Hi.".to_owned() };
    keep(
        &cache.speech(&sentence).unwrap(),
        &SentenceSpeech { samples: vec![0.0, 1.0], words: vec![1] },
    );
    let guesses = vec![Guess { word: "hi".to_owned(), unsure: true }];
    let time = SentenceTime::Spoken { samples: 9, words: vec![4], spoken: 1, guesses };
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
    let body = format!(
        "const {{ speak, measure, predict }} = host.voice;
         const call = {{ language: 'en', voice: '/none/voice', g2p: '/none/g2p', cache: {:?}, version: '1.0.0' }};
         const sentence = {{ words: ['Hi.'], plain: 'Hi.' }};
         const text = ({{ right, left }}) => right == null ? left?.message ?? 'null' : JSON.stringify(right);
         const speech = (await speak(call, sentence)).right;
         return [
             `${{speech.samples.constructor.name}} ${{[...speech.samples]}} ${{speech.words}}`,
             text(await predict(call, [sentence, sentence], 0)),
             text(await predict({{ ...call, version: '1.0.1' }}, [sentence], 0)),
             text(await predict(call, [], 0)),
             text(await measure(call, [sentence], 0.5)),
             text(await measure(call, [sentence], 1)),
         ].join('\\n');",
        folder,
    );
    let files = Folders::open([folder.as_path()]).unwrap();
    let text = text_in(&body, files);
    fs::remove_dir_all(&folder).unwrap();
    let text = text.unwrap();
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines[0], "Float32Array 0,1 1");
    assert!(lines[1].contains(r#""spoken":2,"guesses":[{"word":"hi","kind":"unsure"},"#), "{text}");
    assert!(lines[2].contains("'/none/g2p'"), "{text}");
    assert_eq!(lines[3], "null");
    assert_eq!(lines[4], serde_json::to_string(&measured).unwrap());
    assert!(lines[5].contains("'/none/g2p'"), "{text}");
}
