//! The weight files of the live voices, against the releases of aula-voice that they come from. `weight_file` makes
//! a float32 file from the raw model of a release, and `aula_voice.avw2` of aula-voice makes the hosted file from it, in
//! int8 and f16. The test checks that:
//!
//! - the float32 file has its pinned SHA-256, and the engine has the settings of the release: it loads the file;
//! - with the float32 file of the English voice, the engine gives the durations of ONNX Runtime and nearly its audio. This
//!   file has no equalizer here: the ONNX graph gives the sound before it.
//!   ONNX Runtime needs a minute to open a model, so its output is a file, which
//!   `packages/aula-cli/scripts/onnx-output.ts` writes. This voice has all that the engine can do, so one voice is enough;
//! - the hosted file of each voice gives the length of the float32 file, and nearly the average level of each band. In int8
//!   the pitch moves by some cents and a few tokens by some frames, so the frames of the two files are not compared.
//!
//! The audio is not the bytes of ONNX Runtime. The model turns the phase of a sound that the engine makes, and that phase
//! is a sum over all the samples before it: one rounding step turns all that follows. In some frames the phase is so
//! sensitive that PyTorch differs from itself. So the phase has the median over the frames, because a fault in it is in
//! many frames, and the worst frames have the levels that the model asks for, which do not depend on the phase.
//!
//! The files (about 400 MB) come from the asset cache. A file that is not there is downloaded one time.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::{array, env, fs, iter};

use aula_cdn::{Download, HostedFile};
use aula_contract::NarrationLanguage;
use aula_voice_tts::{Engine, SampleRate, Speech, SpeechOptions, tokens::Tokens, weight_file};
use aula_voices::live_voice;
use cached_dag::{Disk, LockFiles};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::runtime;

/// The raw model of a release.
struct Release {
    language: NarrationLanguage,
    tag: &'static str,
    /// The SHA-256 of `model.safetensors`, of `config.json` and of the float32 file.
    model: &'static str,
    config: &'static str,
    float32: &'static str,
    /// The phonemes of real sentences, and their words and marks with a space between them.
    calls: &'static [(&'static str, &'static str)],
}

/// For each token of `phonemes`, with the pads, the number of its word or mark, from 1, or 0 for none. The calls have one
/// word of the phonemes for each word of the text.
fn words(phonemes: &str) -> Vec<u32> {
    let (mut word, mut before) = (0, ' ');
    let inside = phonemes.chars().map(|c| {
        word += u32::from(c != ' ' && (before == ' ' || ",.!?".contains(c)));
        before = c;
        if c == ' ' { 0 } else { word }
    });
    iter::once(0).chain(inside).chain([0]).collect()
}

const RELEASES: [Release; 3] = [
    Release {
        language: NarrationLanguage::En,
        tag: "v0.0.26-george",
        model: "997f161400eb7add1af47bba997e15a8c864cec4d6a0d6234c9214d59d757c46",
        config: "519b748eecce59fe313dec7d617b0ff38525f8bd624cfa0f6acd8140cbfa4f82",
        float32: "a773131f1f5ff29d70d908bfa006b1aeff6f8bc3b3d82538fb332ae1d0a28a73",
        calls: &[
            ("wˈʌn ɹɪkwˈɛst, θɹˈiː lˈeɪəz.", "one request , three layers ."),
            (
                "ɪn twˈɛnti twˈɛnti θɹˈiː, ɪt kˈʌvəd tˈuː hˈʌndɹəd fˈɪfti θˈaʊzənd dˈɒləz pˈɜː dɪpˈɒzɪtə!",
                "in twenty twenty three , it covered two hundred fifty thousand dollars per depositor !",
            ),
            (
                "wˈaɪ dəz ðə mˈuːv wˈeɪt? ɪt stˈɑːts ɒn ðə fˈɜːst wˈɜːd əv ɪts sˈeɪ, ənd nˈɒt bɪfˈɔː.",
                "why does the move wait ? it starts on the first word of its say , and not before .",
            ),
        ],
    },
    Release {
        language: NarrationLanguage::PtBr,
        tag: "v0.0.4-pt-br",
        model: "294733cba1169d434dd52e6f00154a0eb2b79e4678471d5b0bf3c9c6e9dc1cdc",
        config: "3f27f0132a6438f1f7a59651b0b82a5ce25093c1f994a73e44080435970f84d7",
        float32: "7f42c47c23aeb57275d03cb218ac222458e5eaa26f7e63cdce203c77ab541866",
        calls: &[("ũ peʤˈidʊ, tɾˈes kɐmˈadɐs.", "um pedido , três camadas .")],
    },
    Release {
        language: NarrationLanguage::Es,
        tag: "v0.0.4-jorge",
        model: "a523709a4fdcea372b82f1c7e455337bb15dd9234c2a62f682a0ae4b7a59ea6f",
        config: "90bf75a8afa8b2940b9f0363201596c5d2fb29e0d50a12c63eb9697d988c1813",
        float32: "bd2e54e3006df7f108219c8121738ef9e64cb3695353aaa2cf4948ab0d05c141",
        calls: &[(
            "poɾ kˈe espˈeɾa la xuɡˈada? empjˈesa en la pɾimˈeɾa palˈabɾa de su fɾˈase, i nˈo ˈantes!",
            "por qué espera la jugada ? empieza en la primera palabra de su frase , y no antes !",
        )],
    },
];

fn sha256(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// The bytes of `file` in the asset cache, downloaded from `url` when it is not there.
fn cached(url: &str, file: &HostedFile) -> Vec<u8> {
    let cache = env::var_os("AULA_CACHE")
        .map_or_else(|| env::home_dir().unwrap().join(".cache/aula/assets"), PathBuf::from);
    let disk: Arc<dyn LockFiles> = Arc::new(Disk::default());
    let runtime = runtime::Builder::new_current_thread().enable_time().build().unwrap();
    let started = Download::start(&disk, &cache, file, Path::metadata);
    if let Some(mut download) = runtime.block_on(started).unwrap() {
        let got = Command::new("curl").args(["-sSfL", url]).output().unwrap();
        assert!(got.status.success(), "{url}: {}", String::from_utf8_lossy(&got.stderr));
        download.write(&got.stdout).unwrap();
        assert!(download.finish().unwrap(), "{url} has the wrong SHA-256");
    }
    fs::read(cache.join(file.cache_path())).unwrap()
}

/// The bands of the levels of a frame.
const BANDS: usize = 80;

/// The mel levels (dB) of each frame of the last call of `engine`: the power of the voice and of the noise in each bin.
fn levels(engine: &Engine, speech: &Speech) -> Vec<f32> {
    // A bin has 40 Hz, up to half of the sample rate.
    let bins = engine.rate().hop() + 1;
    let top = f64::from(engine.rate().hertz()) / 2.0;
    let hz = |edge: usize| {
        let mel = 2595.0 * (1.0 + top / 700.0).log10() * edge as f64 / (BANDS + 1) as f64;
        700.0 * (10f64.powf(mel / 2595.0) - 1.0)
    };
    let filters: [Vec<f64>; BANDS] = array::from_fn(|band| {
        let [low, mid, high] = [hz(band), hz(band + 1), hz(band + 2)];
        let part = |bin: usize| {
            let at = bin as f64 * 40.0;
            ((at - low) / (mid - low)).min((high - at) / (high - mid)).max(0.0)
        };
        (0..bins).map(part).collect()
    });
    let power = |log: f32| (2.0 * f64::from(log).min(6.0)).exp();
    let mut levels = Vec::new();
    for frame in engine.spectrum(speech).chunks(3 * bins) {
        for filter in &filters {
            let parts = filter.iter().enumerate();
            let sum: f64 =
                parts.map(|(k, part)| part * (power(frame[k]) + power(frame[k + 2 * bins]))).sum();
            levels.push((10.0 * sum.max(1e-10).log10()) as f32);
        }
    }
    levels
}

/// The mean difference (dB) of the bands of each frame: its 99th percentile over the frames.
fn level_distance(ours: &[f32], reference: &[f32]) -> f64 {
    assert_eq!(ours.len(), reference.len());
    let frames = ours.chunks(BANDS).zip(reference.chunks(BANDS));
    let mut distances: Vec<f64> = frames
        .map(|(a, b)| a.iter().zip(b).map(|(a, b)| f64::from((a - b).abs())).sum::<f64>())
        .map(|sum| sum / BANDS as f64)
        .collect();
    distances.sort_by(f64::total_cmp);
    distances[distances.len() * 99 / 100]
}

/// The mean difference (dB) of the bands, each with its average level over the call.
fn average_distance(ours: &[f32], reference: &[f32]) -> f64 {
    let average = |levels: &[f32], band: usize| {
        let of_band = levels.iter().skip(band).step_by(BANDS);
        of_band.map(|&level| f64::from(level)).sum::<f64>() / (levels.len() / BANDS) as f64
    };
    (0..BANDS).map(|band| (average(ours, band) - average(reference, band)).abs()).sum::<f64>()
        / BANDS as f64
}

/// The power of `reference`, and of its difference from `ours`.
fn powers(ours: &[f32], reference: &[f32]) -> (f64, f64) {
    ours.iter().zip(reference).fold((0.0, 0.0), |(signal, error), (&a, &b)| {
        let (a, b) = (f64::from(a), f64::from(b));
        (signal + b * b, error + (a - b).powi(2))
    })
}

/// The SNR of `ours` in dB: the median of the frames that are not silent, and that of the whole call.
fn snrs(rate: SampleRate, ours: &[f32], reference: &[f32]) -> (f64, f64) {
    let hop = rate.hop();
    assert_eq!(ours.len(), reference.len());
    let snr = |(signal, error): (f64, f64)| 10.0 * (signal / error).log10();
    let whole = powers(ours, reference);
    let silent = 1e-6 * whole.0 * hop as f64 / reference.len() as f64;
    let frames = ours.chunks(hop).zip(reference.chunks(hop)).map(|(a, b)| powers(a, b));
    let mut frames: Vec<f64> = frames.filter(|(signal, _)| *signal >= silent).map(snr).collect();
    frames.sort_by(f64::total_cmp);
    (frames[frames.len() / 2], snr(whole))
}

/// The output of ONNX Runtime for a call of the English release: little-endian float32 values. They are the count of the
/// tokens, the tokens, their durations, the levels of each frame, and the audio.
fn onnx_output() -> (Vec<u32>, Vec<u32>, Vec<f32>, Vec<f32>) {
    let file = include_bytes!("v0.0.26-george.f32");
    let values: Vec<f32> = file.as_chunks().0.iter().map(|v| f32::from_le_bytes(*v)).collect();
    let whole = |values: &[f32]| values.iter().map(|&v| v as u32).collect::<Vec<_>>();
    let (tokens, rest) = values[1..].split_at(values[0] as usize);
    let (durations, rest) = rest.split_at(tokens.len());
    let durations = whole(durations);
    let (levels, audio) = rest.split_at(durations.iter().sum::<u32>() as usize * BANDS);
    (whole(tokens), durations, levels.to_vec(), audio.to_vec())
}

/// The `config.json` of a release without the equalizer of the voice.
fn without_equalizer(config: &[u8]) -> Vec<u8> {
    let mut config: Value = serde_json::from_slice(config).unwrap();
    config["student_config"].as_object_mut().unwrap().remove("eq");
    serde_json::to_vec(&config).unwrap()
}

#[test]
fn the_weight_files_of_the_voices_are_the_models_of_their_releases() {
    for release in RELEASES {
        let raw = |name: &str, sha: &str| {
            let releases = "https://github.com/lucasavila00/aula-voice/releases/download";
            let (origin, key) = (releases.to_owned(), format!("{}/{name}", release.tag));
            let url = format!("{origin}/{key}");
            cached(&url, &HostedFile { origin, key, sha256: sha.to_owned() })
        };
        let model = raw("model.safetensors", release.model);
        let config = raw("config.json", release.config);
        let file = weight_file(&model, &config).unwrap();
        assert_eq!(sha256(&file), release.float32, "{}", release.tag);
        let mut float32 = Engine::new(&file).unwrap();

        if release.language == NarrationLanguage::En {
            let (ids, durations, reference, audio) = onnx_output();
            let mut plain =
                Engine::new(&weight_file(&model, &without_equalizer(&config)).unwrap()).unwrap();
            let (phonemes, text) = release.calls[2];
            let words = words(phonemes);
            let options = SpeechOptions { text, words: &words, ..SpeechOptions::default() };
            let ours = plain.speak(&ids, &options).unwrap();
            assert_eq!(ours.durations, durations);
            let (median, whole) = snrs(plain.rate(), &ours.audio, &audio);
            let p99 = level_distance(&levels(&plain, &ours), &reference);
            println!("ONNX Runtime: SNR {median:.1} / {whole:.1} dB, levels p99 {p99:.4} dB");
            // PyTorch against ONNX Runtime has 59 / 53 dB here.
            assert!(median >= 50.0 && whole >= 40.0 && p99 <= 0.03);
        }

        let pinned = aula_cdn::hosted_file(&live_voice(release.language).weights, None);
        let mut hosted = Engine::new(&cached(&pinned.url(), &pinned)).unwrap();
        for &(phonemes, text) in release.calls {
            let words = words(phonemes);
            let options = SpeechOptions { text, words: &words, ..SpeechOptions::default() };
            let ids = Tokens::of(phonemes).ids;
            let reference = float32.speak(&ids, &options).unwrap();
            let ours = hosted.speak(&ids, &options).unwrap();
            let frames = |speech: &Speech| speech.durations.iter().sum::<u32>();
            let (frames, expected) = (frames(&ours), frames(&reference));
            let distance = average_distance(&levels(&hosted, &ours), &levels(&float32, &reference));
            println!(
                "{}: {frames} frames of {expected}, average levels {distance:.3} dB",
                release.tag
            );
            assert!(frames.abs_diff(expected) * 50 <= expected, "{phonemes}");
            assert!(distance <= 0.5, "{phonemes}");
        }
    }
}
