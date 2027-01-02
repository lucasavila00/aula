//! Tests of the whole engine with random weights (no model files). The golden hashes are those of the portable kernels,
//! which give the bytes of WebAssembly.

use aula_kernels::portable;

use crate::config::Parts;
use crate::meaning::Table;
use crate::weights::synthetic_weight_file;
use crate::{Engine, SampleRate, SpeechOptions};

const IDS: [u32; 9] = [1, 20, 31, 44, 52, 60, 3, 18, 2];
/// The hashes of the optimized build: durations, then audio. When a change of the engine is meant to change them, first
/// check the audio against ONNX Runtime (crates/aula-voices/tests/voice_releases.rs).
const GOLDEN: (&str, &str) = (
    "53f8cd5b50011bedb4a756b2d01cd886a16d8a0abf55dc57b0ba8dfd5c3b872c",
    "dee6fb61493fe8f17e7a4417c806889d3e2fc79ea0ab4c8ca3f26b8547c967a5",
);

/// An equalizer with the five types of filter.
const EQ: &str = r#"{"gain": 1.4, "filters": [{"type": "highpass", "hz": 80, "q": 0.7},
    {"type": "lowshelf", "hz": 200, "db": -3}, {"type": "peaking", "hz": 1367, "q": 1, "db": -10},
    {"type": "highshelf", "hz": 8000, "db": 1}, {"type": "lowpass", "hz": 9000, "q": 0.7}]}"#;
/// The hash of the audio of [`GOLDEN`] with [`EQ`].
const GOLDEN_EQ: &str = "687f71b514fc117f7a79f610fa9c1bd10fb2f9868cae909b2c5cf5246b29fb54";
/// The hash of the audio of the model of [`GOLDEN`] with the levels of the highs.
const GOLDEN_LEVELS: &str = "e29d3617ae01609a115c5260e0f69e60ab8342d743a4e171eb24f32c8f202381";
/// The hash of the audio of a model at 48 kHz with the levels of the highs.
const GOLDEN_48_KHZ: &str = "68512543b7dc2a74d602953bef21ff1e80a63013bcd0c2fd7b4ef695eac713c3";
/// The hash of the audio of that model with the pulses in the highs.
const GOLDEN_PULSES: &str = "8d148db5b59631369216703fc89499f2defb6f46dde76ec95f05d9e114bce140";

fn random_weights(edit: impl Fn(&mut String, &mut Vec<usize>)) -> Vec<u8> {
    synthetic_weight_file(edit)
}

fn engine() -> Engine {
    let mut e = Engine::new(&random_weights(|_, _| {})).unwrap();
    e.set_parity(false);
    e
}

/// SHA-256 (FIPS 180-4) of the little-endian bytes of 32-bit values.
fn sha256(values: impl IntoIterator<Item = u32>) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut data: Vec<u8> = values.into_iter().flat_map(u32::to_le_bytes).collect();
    let bits = (data.len() as u64) * 8;
    data.push(0x80);
    while data.len() % 64 != 56 {
        data.push(0);
    }
    data.extend(bits.to_be_bytes());
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];
    for chunk in data.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes(chunk[4 * i..4 * i + 4].try_into().unwrap());
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let mut v = h;
        for i in 0..64 {
            let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
            let ch = (v[4] & v[5]) ^ (!v[4] & v[6]);
            let t1 = v[7].wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
            let maj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
            v = [
                t1.wrapping_add(s0).wrapping_add(maj),
                v[0],
                v[1],
                v[2],
                v[3].wrapping_add(t1),
                v[4],
                v[5],
                v[6],
            ];
        }
        for (a, b) in h.iter_mut().zip(v) {
            *a = a.wrapping_add(b);
        }
    }
    h.iter().map(|x| format!("{x:08x}")).collect()
}

#[test]
fn sha256_of_abc() {
    // "abc" is not whole 32-bit values; check the empty input and one value instead.
    assert_eq!(sha256([]), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    // SHA-256 of the bytes 00 00 00 00.
    assert_eq!(sha256([0]), "df3f619804a92fdb4057192dc43dd748ea778adc52bc498ce80524c014b81119");
}

#[test]
fn golden_hashes() {
    let out = portable(|| engine().speak(&IDS, &SpeechOptions::default())).unwrap();
    assert_eq!(sha256(out.durations.iter().copied()), GOLDEN.0, "durations");
    assert_eq!(sha256(out.audio.iter().map(|x| x.to_bits())), GOLDEN.1, "audio");
}

/// The output of the encoder for calls of 1 to 70 tokens. A copy of the arithmetic of ONNX Runtime 1.31.1 gave this
/// hash.
#[test]
fn the_encoder_gives_the_bytes_of_onnx_runtime() {
    let mut e = engine();
    e.set_parity(true);
    let encoded = portable(|| {
        [1, 2, 5, 17, 37, 70].map(|length| {
            let ids: Vec<u32> = (0..length).map(|i| (i * 37 + length) % 178).collect();
            e.encode(&ids, &SpeechOptions::default()).unwrap().encoder
        })
    });
    assert_eq!(
        sha256(encoded.concat().iter().map(|x| x.to_bits())),
        "9172558393633ae2a51a72d3e82bb1e74e0133bcbfcc5bf09e1b623a9e6dddcc"
    );
}

/// The bytes that WebAssembly gives too. Without an equalizer (no key, or `null`) no sample changes.
#[test]
fn the_equalizer_of_a_model_filters_the_speech() {
    use crate::weights::{STUDENT_CONFIG, synthetic_weight_file_with};
    let speech = portable(|| engine().speak(&IDS, &SpeechOptions::default())).unwrap().audio;
    let equalized = |eq: &str| {
        let settings = STUDENT_CONFIG.replacen('{', &format!("{{{eq}"), 1);
        let engine = Engine::new(&synthetic_weight_file_with(&settings, |_, _| {})).unwrap();
        let mut samples = speech.clone();
        engine.equalize(&mut samples);
        samples
    };
    assert_eq!(equalized(""), speech);
    assert_eq!(equalized("\"eq\": null, "), speech);
    let filtered = equalized(&format!("\"eq\": {EQ}, "));
    assert_eq!(filtered.len(), speech.len());
    assert_eq!(sha256(filtered.iter().map(|x| x.to_bits())), GOLDEN_EQ);
}

/// `voiced_filters` change the voiced frames in `speak`. The unvoiced frames keep each sample, but for the ramp of 15 ms
/// at each side of an edge.
#[test]
fn the_voiced_filters_of_a_model_change_only_its_voiced_frames() {
    use crate::weights::{STUDENT_CONFIG, synthetic_weight_file_with};
    let hop = SampleRate::Khz24.hop();
    let speak = |eq: &str| {
        let settings = STUDENT_CONFIG.replacen('{', &format!("{{{eq}"), 1);
        let mut e = Engine::new(&synthetic_weight_file_with(&settings, |_, _| {})).unwrap();
        let speech = e.speak(&IDS, &SpeechOptions::default()).unwrap();
        let voiced = e.scratch.voiced(speech.audio.len() / hop);
        (speech.audio, voiced)
    };
    let (plain, voiced) = speak("");
    let list = r#"[{"type": "peaking", "hz": 5830, "q": 14.5, "db": -12}]"#;
    let with = |filters: &str| format!(r#""eq": {{"gain": 0, "filters": []{filters}}}, "#);
    for none in [with(""), with(r#", "voiced_filters": []"#)] {
        assert_eq!(speak(&none).0, plain);
    }
    let (filtered, _) = speak(&with(&format!(r#", "voiced_filters": {list}"#)));
    let (mut changed, mut kept) = (0, 0);
    for (i, (a, b)) in filtered.chunks(hop).zip(plain.chunks(hop)).enumerate() {
        // The ramp is in the two frames at each side of an edge.
        let near = &voiced[i.saturating_sub(2)..voiced.len().min(i + 3)];
        if near.iter().all(|&voiced| voiced) {
            assert_ne!(a, b, "voiced frame {i}");
            changed += 1;
        } else if near.iter().all(|&voiced| !voiced) {
            assert_eq!(a, b, "unvoiced frame {i}");
            kept += 1;
        }
    }
    assert!(changed > 0 && kept > 0, "{changed} voiced frames, {kept} unvoiced frames");
}

/// [`IDS`] spoken by a model with the levels of the highs. `edit` changes its weights.
fn with_levels(edit: impl Fn(&str, &mut [f32])) -> crate::Speech {
    use crate::weights::{STUDENT_CONFIG, Weights, synthetic_weight_file_with};
    let settings = STUDENT_CONFIG.replacen('{', "{\"high_levels\": true, ", 1);
    let mut weights = Weights::read(&synthetic_weight_file_with(&settings, |_, _| {})).unwrap();
    for ((name, _), values) in weights.list.iter().zip(&mut weights.tensors) {
        edit(name, values);
    }
    let mut engine = Engine::of(weights);
    portable(|| engine.speak(&IDS, &SpeechOptions::default())).unwrap()
}

/// A model at 48 kHz has two times the samples in a frame, and it can have pulses in the highs of its voiced frames. The bytes are those that WebAssembly gives too.
#[test]
fn a_model_at_48_khz_speaks_with_the_same_code() {
    use crate::weights::{STUDENT_CONFIG, synthetic_weight_file_with};
    for (pops, audio) in [(false, GOLDEN_48_KHZ), (true, GOLDEN_PULSES)] {
        let settings = STUDENT_CONFIG
            .replacen('{', &format!("{{\"high_levels\": true, \"pops\": {pops}, "), 1)
            .replace("\"sample_rate\": 24000", "\"sample_rate\": 48000")
            .replace("\"hop\": 300", "\"hop\": 600")
            .replace("\"head_fft\": 600", "\"head_fft\": 1200")
            .replace("\"harmonic_limit\": 0.1042", "\"harmonic_limit\": 0.0521");
        let mut e = Engine::new(&synthetic_weight_file_with(&settings, |_, _| {})).unwrap();
        assert_eq!((e.rate(), e.rate().hop()), (SampleRate::Khz48, 600));
        let speech = portable(|| e.speak(&IDS, &SpeechOptions::default())).unwrap();
        assert_eq!(speech.audio.len(), speech.durations.iter().sum::<u32>() as usize * 600);
        assert_eq!(sha256(speech.durations.iter().copied()), GOLDEN.0, "durations");
        assert_eq!(sha256(speech.audio.iter().map(|x| x.to_bits())), audio, "audio");
        let fast = e.speak(&IDS, &SpeechOptions::default()).unwrap();
        e.set_parity(true);
        let exact = e.speak(&IDS, &SpeechOptions::default()).unwrap();
        let (snr, max) = distance(&fast.audio, &exact.audio);
        assert!(snr >= 100.0 && max <= 1e-5, "SNR {snr:.1} dB, max {max:e}");
    }
}

/// The bytes that WebAssembly gives too.
#[test]
fn a_model_with_the_levels_of_the_highs_makes_its_sound_from_them() {
    let speech = with_levels(|_, _| {});
    assert_eq!(sha256(speech.durations.iter().copied()), GOLDEN.0, "durations");
    assert_eq!(sha256(speech.audio.iter().map(|x| x.to_bits())), GOLDEN_LEVELS, "audio");
    // Each of the two ways of the levels to the sound changes it.
    let without = |tensors: &[&str]| {
        with_levels(|name, values| {
            if tensors.iter().any(|tensor| name.ends_with(tensor)) {
                values.fill(0.0);
            }
        })
        .audio
    };
    let neither = without(&["level_in.weight", "level_out.weight"]);
    assert_ne!(without(&["level_in.weight"]), neither);
    assert_ne!(without(&["level_out.weight"]), neither);
}

/// The words of the text change the lengths and the pitch of a voice with a language model, and not those of another voice.
#[test]
fn a_model_that_knows_the_words_reads_them_in_the_text() {
    use crate::weights::{STUDENT_CONFIG, synthetic_weight_file_of, synthetic_weight_file_with};
    let parts = "{\"reading_encoder\": true, \"text_states\": 512, ";
    let settings = STUDENT_CONFIG.replacen('{', parts, 1);
    let words = [0, 1, 1, 1, 0, 2, 2, 3, 0];
    // A table with rows as wide as the blocks has no layer to them.
    let wide = synthetic_weight_file_of(&settings, 256, |_, _| {});
    assert!(!String::from_utf8_lossy(&wide).contains("text_model.up"));
    let mut wide = Engine::new(&wide).unwrap();
    let mut say = |text| {
        wide.speak(&IDS, &SpeechOptions { text, words: &words, ..SpeechOptions::default() })
            .unwrap()
            .audio
    };
    assert_ne!(say("the cat ."), say("the cafe ."));

    let mut knows = Engine::new(&synthetic_weight_file_with(&settings, |_, _| {})).unwrap();
    let mut speak = |text: &str, words: &[u32]| {
        portable(|| knows.speak(&IDS, &SpeechOptions { text, words, ..SpeechOptions::default() }))
    };
    let speech = speak("the cat .", &words).unwrap();
    assert_eq!(speak("the cat .", &words).unwrap(), speech);
    // Capitals and accents do not count, and each token has the states of its word.
    assert_eq!(speak("The C\u{e1}t .", &words).unwrap(), speech);
    assert_ne!(speak("the cafe .", &words).unwrap().audio, speech.audio);
    assert_ne!(speak("the cat .", &[0, 2, 2, 2, 0, 1, 1, 3, 0]).unwrap().audio, speech.audio);
    let error = |result: Result<crate::Speech, crate::EngineError>| result.unwrap_err().to_string();
    assert_eq!(
        error(speak("", &[])),
        "the voice needs the word of each token: 0 words for 9 tokens"
    );
    assert_eq!(error(speak("the cat", &words)), "a token has the word 3 of a text of 2 words");
    assert_eq!(
        error(speak(&"cat ".repeat(511), &words)),
        "the sentence has 513 pieces of words for the language model of the voice; the limit is 512"
    );
    let plain = |text| {
        portable(|| {
            engine().speak(&IDS, &SpeechOptions { text, words: &words, ..SpeechOptions::default() })
        })
    };
    assert_eq!(plain("the cat .").unwrap(), plain("").unwrap());
}

/// The levels are 0 in an unvoiced frame: a text with no voice has the sound of a model whose levels go nowhere.
#[test]
fn an_unvoiced_frame_has_no_levels() {
    let voice = |voiced: f32, ways: f32| {
        with_levels(move |name, values| {
            if name == "vowel_tokens" {
                values.fill(voiced);
            } else if name == "model.prosody_flow.scale" {
                values[1] = 0.0;
            } else if name == "model.prosody_flow.mean" {
                values[1] = voiced;
            } else if name.starts_with("model.head.level_") {
                values.iter_mut().for_each(|value| *value *= ways);
            }
        })
        .audio
    };
    assert_eq!(voice(0.0, 1.0), voice(0.0, 0.0));
    assert_ne!(voice(1.0, 1.0), voice(1.0, 0.0));
}

#[test]
fn optimized_against_parity() {
    let mut e = engine();
    let a = e.speak(&IDS, &SpeechOptions::default()).unwrap();
    e.set_parity(true);
    let b = e.speak(&IDS, &SpeechOptions::default()).unwrap();
    assert_eq!(a.durations, b.durations);
    let (snr, max) = distance(&a.audio, &b.audio);
    assert!(snr >= 100.0 && max <= 1e-5, "SNR {snr:.1} dB, max {max:e}");
}

/// The SNR of `ours` against `reference` in decibels, and its largest error, relative to the peak.
fn distance(ours: &[f32], reference: &[f32]) -> (f64, f32) {
    assert_eq!(ours.len(), reference.len());
    let (mut error, mut signal, mut max, mut peak) = (0.0f64, 0.0f64, 0.0f32, 0.0f32);
    for (x, y) in ours.iter().zip(reference) {
        error += ((x - y) as f64).powi(2);
        signal += (*y as f64).powi(2);
        max = max.max((x - y).abs());
        peak = peak.max(y.abs());
    }
    (10.0 * (signal / error.max(1e-300)).log10(), max / peak)
}

/// Engines on threads of their own, with the same weights in memory, give the speech of one engine: that of the portable
/// kernels, but for the last bits.
#[test]
fn engines_with_shared_weights_speak_at_the_same_time() {
    let ids: Vec<u32> = (0..160).map(|i| 1 + (i * 7) % 60).collect();
    let first = engine();
    let exact = portable(|| first.another().speak(&ids, &SpeechOptions::default())).unwrap();
    let all: Vec<_> = std::thread::scope(|scope| {
        let threads: Vec<_> = (0..3)
            .map(|_| {
                let mut engine = first.another();
                let ids = &ids;
                scope.spawn(move || engine.speak(ids, &SpeechOptions::default()).unwrap())
            })
            .collect();
        threads.into_iter().map(|thread| thread.join().unwrap()).collect()
    });
    for speech in all {
        assert_eq!(speech.durations, exact.durations);
        let (snr, _) = distance(&speech.audio, &exact.audio);
        assert!(snr >= 30.0, "SNR {snr:.1} dB");
    }
}

#[test]
fn the_same_bytes_on_reuse() {
    let mut e = engine();
    let short = e.speak(&IDS, &SpeechOptions::default()).unwrap();
    let long: Vec<u32> = (0..160).map(|i| 1 + (i * 7) % 60).collect();
    e.speak(&long, &SpeechOptions::default()).unwrap();
    let again = e.speak(&IDS, &SpeechOptions::default()).unwrap();
    assert_eq!(again.durations, short.durations);
    assert!(again.audio.iter().zip(&short.audio).all(|(a, b)| a.to_bits() == b.to_bits()));
    assert_eq!(e.durations(&IDS, &SpeechOptions::default()).unwrap(), short.durations);
    // A failed call changes nothing.
    let huge = SpeechOptions { durations: Some(&[1 << 23, 1]), ..SpeechOptions::default() };
    assert!(e.speak(&[1, 2], &huge).is_err());
    e.speak(&long, &SpeechOptions::default()).unwrap();
    assert_eq!(e.speak(&IDS, &SpeechOptions::default()).unwrap(), short);
}

#[test]
fn given_durations_give_audio_of_that_length() {
    let mut e = engine();
    let durations: Vec<u32> = (0..9).map(|i| 1 + i % 5).collect();
    let out = e
        .speak(&IDS, &SpeechOptions { durations: Some(&durations), ..SpeechOptions::default() })
        .unwrap();
    assert_eq!(out.audio.len(), durations.iter().sum::<u32>() as usize * e.rate().hop());
    assert_eq!(out.durations, durations);
    assert!(out.audio.iter().all(|x| x.is_finite()) && out.audio.iter().any(|&x| x != 0.0));
}

/// A speech with given durations does not run the network of the durations. The engine is new, so no buffer has
/// values of a call that ran it.
#[test]
fn the_predicted_durations_give_the_same_samples_when_they_are_given() {
    let first = engine();
    let predicted = first.another().speak(&IDS, &SpeechOptions::default()).unwrap();
    let options =
        SpeechOptions { durations: Some(&predicted.durations), ..SpeechOptions::default() };
    let given = first.another().speak(&IDS, &options).unwrap();
    assert_eq!(given.durations, predicted.durations);
    assert!(
        given.audio.iter().map(|x| x.to_bits()).eq(predicted.audio.iter().map(|x| x.to_bits()))
    );
}

/// The model always gets speed 1 (aula issue #527): the frames of each token are the predicted
/// frames, round(exp(clip(logit, 0, log 401)) - 1), with no other factor.
#[test]
fn the_model_always_speaks_at_speed_1() {
    let mut e = engine();
    let ids: Vec<u32> = (1..60).collect();
    let logits = e.encode(&ids, &SpeechOptions::default()).unwrap().logits;
    let at_speed_1: Vec<u32> = logits
        .iter()
        .map(|&x| {
            ((aula_kernels::exp(x.clamp(0.0, crate::model::TOP_LOGIT)) - 1.0).round_ties_even()
                as u32)
                .max(1)
        })
        .collect();
    assert_eq!(e.durations(&ids, &SpeechOptions::default()).unwrap(), at_speed_1);
    assert_eq!(e.speak(&ids, &SpeechOptions::default()).unwrap().durations, at_speed_1);
}

/// The input faults of #24 that the types of Rust allow (whole numbers are already whole).
#[test]
fn bad_inputs_give_errors() {
    let mut s = engine();
    let fails = |e: &mut Engine, ids: &[u32], o: SpeechOptions, what: &str| {
        let error = e.speak(ids, &o).err().unwrap_or_else(|| panic!("no error for {what}"));
        assert!(!error.to_string().is_empty());
    };
    fails(&mut s, &[], SpeechOptions::default(), "no tokens");
    fails(&mut s, &[178], SpeechOptions::default(), "a token out of range");
    let huge = [u32::MAX; 9];
    fails(
        &mut s,
        &IDS,
        SpeechOptions { durations: Some(&huge), ..SpeechOptions::default() },
        "huge durations",
    );
    fails(
        &mut s,
        &IDS,
        SpeechOptions { durations: Some(&[1; 3]), ..SpeechOptions::default() },
        "short durations",
    );
    fails(
        &mut s,
        &IDS,
        SpeechOptions { durations: Some(&[0; 9]), ..SpeechOptions::default() },
        "no frames",
    );
}

#[test]
fn bad_weight_files_give_errors() {
    let good = random_weights(|_, _| {});
    for cut in [0, 3, 7, 20, 200, good.len() / 2, good.len() - 1] {
        let error = Engine::new(&good[..cut]).err().expect("a truncated file");
        assert!(!error.to_string().is_empty());
    }
    let mut longer = good.clone();
    longer.extend([0; 16]);
    assert!(Engine::new(&longer).is_err(), "bytes after the tensors");
    // A header whose shapes do not match the model.
    let lies = random_weights(|name, shape| {
        if name.ends_with("attention.qkv.weight") {
            shape[1] = 192;
        }
    });
    assert!(Engine::new(&lies).is_err(), "a qkv shape that does not match");
    let renamed = random_weights(|name, _| {
        if name == "model.tokens.weight" {
            *name = "model.token.weight".into();
        }
    });
    assert!(Engine::new(&renamed).is_err(), "a renamed tensor");
    // A config that does not match the tensors.
    for (own, other) in [
        ("\"vocab\":178", "\"vocab\":500"),
        ("\"voices\":2", "\"voices\":9"),
        ("\"channels\":192", "\"channels\":256"),
        ("\"head_blocks\":8", "\"head_blocks\":9"),
    ] {
        let at = good.windows(own.len()).position(|w| w == own.as_bytes()).unwrap();
        let mut wrong = good.clone();
        wrong[at..at + own.len()].copy_from_slice(other.as_bytes());
        assert!(Engine::new(&wrong).is_err(), "{other}");
    }
    // A header that is longer than the file.
    let mut header = good.clone();
    header[4..8].copy_from_slice(&u32::MAX.to_le_bytes());
    assert!(Engine::new(&header).is_err(), "a header longer than the file");
    // A NaN weight.
    let mut nan = good.clone();
    let header = u32::from_le_bytes(nan[4..8].try_into().unwrap()) as usize;
    let at = (8 + header).div_ceil(16) * 16;
    nan[at..at + 4].copy_from_slice(&f32::NAN.to_le_bytes());
    assert!(Engine::new(&nan).is_err(), "a NaN weight");
}

#[test]
fn a_model_with_other_settings_does_not_load() {
    use crate::weights::{STUDENT_CONFIG, synthetic_weight_file_with};
    let other = STUDENT_CONFIG.replace("\"harmonic_limit\": 0.1042", "\"harmonic_limit\": 0.2083");
    let error = Engine::new(&synthetic_weight_file_with(&other, |_, _| {})).err().unwrap();
    assert_eq!(
        error.to_string(),
        "the model's config.json has harmonic_limit 0.2083; the engine has 0.1042"
    );
    let missing = STUDENT_CONFIG.replace("\"source_aperiodic\": true, ", "");
    let error = Engine::new(&synthetic_weight_file_with(&missing, |_, _| {})).err().unwrap();
    assert_eq!(
        error.to_string(),
        "the model's config.json has no source_aperiodic; the engine has true"
    );
    let new = STUDENT_CONFIG.replace("\"voiced_vowels\"", "\"new_setting\": 1, \"voiced_vowels\"");
    let error = Engine::new(&synthetic_weight_file_with(&new, |_, _| {})).err().unwrap();
    assert_eq!(
        error.to_string(),
        "the model's config.json has new_setting 1, a setting that the engine does not know"
    );
}

/// The raw files of a release whose model has the tensors of `file` (an engine weight file):
/// `model.safetensors` with each tensor in its PyTorch layout, and `config.json`.
fn raw_release(file: &[u8]) -> (Vec<u8>, Vec<u8>) {
    use crate::weights::{STUDENT_CONFIG, Weights};
    let w = Weights::read(file).unwrap();
    let mut header = Vec::new();
    let mut data: Vec<u8> = Vec::new();
    let mut vowels = Vec::new();
    for ((name, shape), values) in w.list.iter().zip(&w.tensors) {
        if name == "vowel_tokens" {
            vowels = (0..values.len()).filter(|&i| values[i] == 1.0).collect::<Vec<_>>();
            continue;
        }
        let name = name.strip_prefix("model.").unwrap();
        let embedding = name.ends_with("tokens.weight") || name.ends_with("voices.weight");
        let (raw, values): (Vec<usize>, Vec<f32>) = match shape[..] {
            [k, c] if name.contains("depthwise") => {
                (vec![c, 1, k], (0..c * k).map(|r| values[(r % k) * c + r / k]).collect())
            }
            [k, i, o] => (
                vec![o, i, k],
                (0..o * i * k)
                    .map(|r| values[((r % k) * i + (r / k) % i) * o + r / (k * i)])
                    .collect(),
            ),
            [i, o] if !embedding => {
                (vec![o, i], (0..o * i).map(|r| values[(r % i) * o + r / i]).collect())
            }
            _ => (shape.clone(), values.clone()),
        };
        let start = data.len();
        data.extend(values.iter().flat_map(|v| v.to_le_bytes()));
        header.push(format!(
            "\"{name}\": {{\"dtype\": \"F32\", \"shape\": {raw:?}, \"data_offsets\": [{start}, {}]}}",
            data.len()
        ));
    }
    let header = format!("{{\"__metadata__\": {{\"format\": \"pt\"}}, {}}}", header.join(", "));
    let mut model = (header.len() as u64).to_le_bytes().to_vec();
    model.extend(header.as_bytes());
    model.extend(data);
    let config = format!(
        "{{\"format\": \"aula-voice-raw\", \"format_version\": 1, \"student_config\": {STUDENT_CONFIG}, \"tokens\": {{\"vowel_ids\": {vowels:?}}}}}"
    );
    (model, config.into_bytes())
}

#[test]
fn the_weight_file_of_a_release_loads_and_speaks_as_its_tensors() {
    let file = random_weights(|_, _| {});
    let (model, config) = raw_release(&file);
    let made = crate::weight_file(&model, &config).unwrap();
    // The same raw files give the same bytes.
    assert_eq!(crate::weight_file(&model, &config).unwrap(), made);
    let mut ours = Engine::new(&made).unwrap();
    ours.set_parity(false);
    let o = SpeechOptions::default();
    assert_eq!(ours.speak(&IDS, &o).unwrap(), engine().speak(&IDS, &o).unwrap());
    // The header has `student_config` with no spaces, and the keys in their order.
    let text = String::from_utf8_lossy(&made[8..200]).into_owned();
    assert!(
        text.contains("\"student_config\": {\"acoustic_layers\":5,\"aperiodic_bias\":-3,"),
        "{text}"
    );
}

#[test]
fn a_release_that_does_not_fit_the_student_gives_errors() {
    let (model, config) = raw_release(&random_weights(|_, _| {}));
    let error = |model: &[u8], config: &str| {
        crate::weight_file(model, config.as_bytes()).unwrap_err().to_string()
    };
    let config = String::from_utf8(config).unwrap();
    assert!(
        error(&model, &config.replace("aula-voice-raw", "other")).contains("\"aula-voice-raw\" 1")
    );
    assert!(
        error(&model, &config.replace("\"vocab_size\": 178", "\"vocab_size\": 177"))
            .contains("vocab_size")
    );
    assert!(error(&model[..100], &config).contains("truncated"));
    let mut f64 = model.clone();
    let at = f64.windows(5).position(|w| w == b"\"F32\"").unwrap();
    f64[at + 1..at + 4].copy_from_slice(b"F64");
    assert!(error(&f64, &config).contains("of the type F64"));
}

/// The random weight file with the tensor `name` stored as `dtype`, with the bytes `bytes`
/// (without the padding).
fn with_tensor(name: &str, dtype: &str, bytes: &[u8]) -> Vec<u8> {
    use crate::weights::tensor_list;
    let good = random_weights(|_, _| {});
    let length = u32::from_le_bytes(good[4..8].try_into().unwrap()) as usize;
    let header = String::from_utf8(good[8..8 + length].to_vec()).unwrap();
    let entry = header.find(&format!("[\"{name}\",")).unwrap();
    let dtype_at = entry + header[entry..].find("\"f32\"").unwrap();
    let header = format!("{}\"{dtype}\"{}", &header[..dtype_at], &header[dtype_at + 5..]);
    let pad = |file: &mut Vec<u8>| file.resize(file.len().div_ceil(16) * 16, 0);
    let mut file = b"AVW2".to_vec();
    file.extend((header.len() as u32).to_le_bytes());
    file.extend(header.as_bytes());
    pad(&mut file);
    let mut at = (8 + length).div_ceil(16) * 16;
    for (tensor, shape) in
        tensor_list(178, 2, 8, Parts::default(), SampleRate::Khz24, Table::default())
    {
        let size = shape.iter().product::<usize>() * 4;
        file.extend(if tensor == name { bytes } else { &good[at..at + size] });
        pad(&mut file);
        at += size.div_ceil(16) * 16;
    }
    file
}

/// The index of the tensor `name` in the weight file.
fn index_of(name: &str) -> usize {
    crate::weights::tensor_list(178, 2, 8, Parts::default(), SampleRate::Khz24, Table::default())
        .iter()
        .position(|(n, _)| n == name)
        .unwrap()
}

#[test]
fn an_i8_tensor_is_its_codes_times_the_scale_of_each_output_channel() {
    let name = "model.head.blocks.0.expand.weight";
    let (inputs, channels) = (256, 768);
    let scales: Vec<f32> = (0..channels).map(|c| (c + 1) as f32 / 1024.0).collect();
    let codes: Vec<i8> = (0..inputs * channels).map(|i| (i % 256) as u8 as i8).collect();
    let mut bytes: Vec<u8> = scales.iter().flat_map(|s| s.to_le_bytes()).collect();
    bytes.extend(codes.iter().map(|&c| c as u8));
    let weights = crate::weights::Weights::read(&with_tensor(name, "i8", &bytes)).unwrap();
    let values = &weights.tensors[index_of(name)];
    assert_eq!(values.len(), inputs * channels);
    for (i, v) in values.iter().enumerate() {
        assert_eq!(v.to_bits(), (codes[i] as f32 * scales[i % channels]).to_bits(), "value {i}");
    }
}

#[test]
fn an_f16_tensor_has_its_values() {
    // Each finite code.
    let name = "model.head.out.weight";
    let n = 256 * 903;
    let codes: Vec<u16> =
        (0..n).map(|i| (i % 0x7c00) as u16 | (((i / 0x7c00) as u16 & 1) << 15)).collect();
    let bytes: Vec<u8> = codes.iter().flat_map(|c| c.to_le_bytes()).collect();
    let weights = crate::weights::Weights::read(&with_tensor(name, "f16", &bytes)).unwrap();
    let values = &weights.tensors[index_of(name)];
    assert_eq!(values, &aula_kernels::decode_f16_le(&bytes));
}

#[test]
fn the_reader_refuses_other_bytes_an_unknown_dtype_a_missing_scale_and_a_truncated_tensor() {
    let error = |file: &[u8]| Engine::new(file).err().expect("an error").to_string();
    assert_eq!(
        error(b"not a weight file"),
        "not an engine weight file (it does not start with \"AVW2\")"
    );
    let name = "model.tokens.weight";
    let f64 = with_tensor(name, "f64", &vec![0; 178 * 192 * 8]);
    assert!(error(&f64).contains("the dtype of \"model.tokens.weight\" is Some(\"f64\")"));
    // vowel_tokens is the last tensor: a file that stops in its scales, then in its codes.
    let vowels = with_tensor("vowel_tokens", "i8", &[0; 178 * 4 + 178]);
    let start = vowels.len() - (178 * 5usize).div_ceil(16) * 16;
    for cut in [start + 100, start + 178 * 4 + 10] {
        assert!(error(&vowels[..cut]).contains("truncated in the tensor \"vowel_tokens\""));
    }
    // A scale that is not finite.
    let mut nan = vec![0u8; 178 * 5];
    nan[..4].copy_from_slice(&f32::NAN.to_le_bytes());
    assert!(error(&with_tensor("vowel_tokens", "i8", &nan)).contains("not finite"));
}
