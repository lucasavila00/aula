//! The cues of a script.

use aula_contract::WordSounds;
use aula_diagnostic::Location;
use aula_narration::cue::{joined, time};
use aula_narration::script::ScriptCue;
use aula_narration::speech::{SentenceSpeech, SentenceTime};
use aula_script::narration::CueKind;

fn cue(place: Option<Location>) -> ScriptCue {
    ScriptCue {
        text: "— !".into(),
        words: vec![],
        spoken: true,
        read_seconds: 0.0,
        kind: CueKind::Paragraph,
        place,
        pause: 0.0,
        plain: vec![],
        ipa: vec![],
        sentences: vec![],
        sentence_pause: 0.0,
        says: vec![],
    }
}

#[test]
fn a_cue_with_no_spoken_words_is_an_error_at_its_line() {
    let d = cue(Some(Location::new("videos/one.ts", 12, 5))).no_spoken(2);
    assert_eq!(d.message, "cannot narrate paragraph in chapter 2: \"— !\" has no spoken words");
    assert_eq!(d.code.as_deref(), Some("cue-no-spoken"));
    assert_eq!(d.hint.as_deref(), Some("give the paragraph words that the narrator can say"));
    assert_eq!(d.location, Some(Location::new("videos/one.ts", 12, 5)));
    assert!(cue(None).no_spoken(2).location.is_none());
}

#[test]
fn a_cue_has_the_words_the_text_and_the_sounds_of_each_sentence() {
    let [words, plain] =
        [["a", "[b](/bˈiː/)", "c.", "d"], ["a", "", "c.", "d"]].map(|list| list.map(String::from));
    let sounds = |word: u32, sounds: &str| WordSounds { word, sounds: sounds.into() };
    let cue = |plain: &[String], sentences: &[u32]| ScriptCue {
        words: words.to_vec(),
        plain: plain.to_vec(),
        ipa: vec![sounds(2, "sˈiː"), sounds(3, "dˈiː")],
        sentences: sentences.to_vec(),
        ..cue(None)
    };
    let sentences = cue(&plain, &[0, 3]).spoken_sentences().unwrap();
    let [first, second] = &sentences[..] else { panic!("{sentences:?}") };
    assert_eq!((&first.words[..], &*first.plain), (&words[..3], "a c."));
    assert_eq!((&second.words[..], &*second.plain), (&words[3..], "d"));
    // The place of a word is that in its sentence.
    assert_eq!(
        (&first.ipa[..], &second.ipa[..]),
        (&[sounds(2, "sˈiː")][..], &[sounds(1, "dˈiː")][..])
    );
    for starts in [&[1][..], &[0, 4], &[]] {
        let error = cue(&plain, starts).spoken_sentences().unwrap_err();
        assert_eq!(error.code.as_deref(), Some("speech-sentences"));
        assert!(error.message.contains("do not fit a cue of 4 words"), "{}", error.message);
    }
    assert!(cue(&plain[..3], &[0]).spoken_sentences().is_err());
}

#[test]
fn the_pause_of_a_cue_is_between_the_sounds_of_its_sentences() {
    // 7,200 samples of margin, the sound, then 9,600 of margin.
    let speech = |sound: usize, words: &[u32]| SentenceSpeech {
        samples: [vec![0.0; 7200], vec![0.5; sound], vec![0.0; 9600]].concat(),
        words: words.to_vec(),
        browser: None,
    };
    let speeches = [speech(9600, &[7200, 12_000]), speech(4800, &[7200])];
    let second = 26_400 + 48_000 - 16_800;
    let made = joined(speeches.to_vec(), 1.0);
    assert_eq!(made.len(), second as usize + 21_600);
    let (last, next) = (7200 + 9600, second as usize + 7200);
    assert_eq!(next - last, 48_000);
    assert!(made[last..next].iter().all(|&sample| sample == 0.0));
    assert!(made[next..next + 4800].iter().all(|&sample| sample == 0.5));
    // The times have the same places.
    let times = speeches.map(|SentenceSpeech { samples, words, .. }| SentenceTime::Spoken {
        samples: samples.len() as u32,
        words,
        spoken: Some(2),
    });
    let made_time = time(times.to_vec(), 1.0).unwrap();
    assert_eq!(made_time.sentences, [0, second]);
    assert_eq!(made_time.words, [7200, 12_000, second + 7200]);
    assert_eq!((made_time.samples as usize, made_time.spoken), (made.len(), Some(4)));
    // A pause shorter than the two margins is the two margins.
    assert_eq!(time(times.to_vec(), 0.1).unwrap().sentences, [0, 26_400]);
}
