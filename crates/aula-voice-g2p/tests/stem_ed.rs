//! aula's addition to misaki's `-ed` rule: the past tense of a dictionary word with a doubled
//! consonant (`capped`) or `-ied` (`carried`) is read from its stem, not by eSpeak NG. misaki
//! gives these to eSpeak NG, so they are not in the parity fixtures.

use aula_voice_g2p::{Espeak, G2p};

struct NoEspeak;

impl Espeak for NoEspeak {
    fn text_to_phonemes(&mut self, text: &str) -> String {
        panic!("{text:?} went to eSpeak NG")
    }
}

fn read(text: &str) -> String {
    G2p::new().unwrap().phonemize(text, &mut NoEspeak).unwrap()
}

/// The reading of `past` is the reading of `stem` and the ending of its last sound.
fn assert_past(past: &str, stem: &str, ending: &str) {
    let want = format!("{}{ending}", read(stem));
    assert_eq!(read(past), want, "{past}");
}

#[test]
fn doubled_consonant_ed_reads_as_the_stem_and_its_ending() {
    assert_past("capped", "cap", "t");
    assert_past("dropped", "drop", "t");
    assert_past("planned", "plan", "d");
    assert_past("stopped", "stop", "t");
    assert_past("padded", "pad", "ɪd");
    assert_past("fitted", "fit", "ɪd");
}

#[test]
fn ied_reads_as_the_y_word_and_its_ending() {
    assert_past("carried", "carry", "d");
    assert_past("applied", "apply", "d");
}

#[test]
fn the_ed_of_a_word_that_misaki_reads_does_not_change() {
    assert_eq!(read("picked"), format!("{}t", read("pick")));
    assert_eq!(read("baked"), format!("{}t", read("bake")));
}
