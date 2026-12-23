//! The neural G2P: its text rules and its choice of words on a small model that reads each
//! letter as itself, and parity with the Python model of aula-voice.

use aula_voice_g2p::neural::{Doubt, NeuralG2p, clean};
use aula_voice_g2p::spoken::Language;

/// A filter that knows every word.
const ALL: [u8; 8] = [0xff; 8];

/// A model whose output is the input: the letter `a` to `z` gives itself in its first slot, and the
/// other characters give themselves too. The symbols with a stress mark, which say what a vowel is,
/// are never an output. The blocks change nothing, `readings` is the list of pronunciations, and
/// `known` is the filter of the known words.
fn letters(language: Language, readings: &str, known: &[u8]) -> NeuralG2p {
    const CHANNELS: usize = 192;
    let characters = " \"',-.?abcdefghijklmnopqrstuvwxyzé—…";
    let count = characters.chars().count();
    let stressed = ["ˈa", "ˈe", "ˈi", "ˈo", "ˈu"];
    let symbols: Vec<String> =
        characters.chars().map(String::from).chain(stressed.map(String::from)).collect();
    // The first channels are the characters, and the channel after them is "not the first slot".
    let mut embedding = vec![0f32; (count + 1) * CHANNELS];
    let mut slots = vec![0f32; 16 * CHANNELS];
    let mut out = vec![0f32; (symbols.len() + 1) * CHANNELS];
    let mut bias = vec![0f32; symbols.len() + 1];
    bias[count + 1..].fill(-100.0);
    for n in 1..=count {
        embedding[n * CHANNELS + n] = 1.0;
        out[n * CHANNELS + n] = 1.0;
    }
    for slot in 1..16 {
        slots[slot * CHANNELS + count + 1] = 4.0;
    }
    out[count + 1] = 4.0;
    let mut tensors: Vec<(String, Vec<usize>, Vec<f32>)> = vec![
        ("characters.weight".into(), vec![count + 1, CHANNELS], embedding),
        ("slots.weight".into(), vec![16, CHANNELS], slots),
        ("out.weight".into(), vec![symbols.len() + 1, CHANNELS], out),
        ("out.bias".into(), vec![symbols.len() + 1], bias),
    ];
    let (c, f, kernel) = (CHANNELS, 8, 5);
    for part in ["encoder", "decoder"] {
        let block = format!("{part}.blocks.0");
        for (name, shape) in [
            (format!("{block}.norm1.weight"), vec![c]),
            (format!("{block}.norm1.bias"), vec![c]),
            (format!("{block}.attention.qkv.weight"), vec![3 * c, c]),
            (format!("{block}.attention.qkv.bias"), vec![3 * c]),
            (format!("{block}.attention.out.weight"), vec![c, c]),
            (format!("{block}.attention.out.bias"), vec![c]),
            (format!("{block}.norm2.weight"), vec![c]),
            (format!("{block}.norm2.bias"), vec![c]),
            (format!("{block}.depthwise.weight"), vec![c, 1, kernel]),
            (format!("{block}.depthwise.bias"), vec![c]),
            (format!("{block}.expand.weight"), vec![f, c]),
            (format!("{block}.expand.bias"), vec![f]),
            (format!("{block}.project.weight"), vec![c, f]),
            (format!("{block}.project.bias"), vec![c]),
            (format!("{part}.norm.weight"), vec![c]),
            (format!("{part}.norm.bias"), vec![c]),
        ] {
            let size = shape.iter().product();
            let value = if name.ends_with("norm.weight") { 1.0 } else { 0.0 };
            tensors.push((name, shape, vec![value; size]));
        }
    }
    let config = serde_json::json!({
        "characters": characters, "channels": c, "heads": 4,
        "symbols": symbols, "feedforward": f, "kernel": kernel, "layers": 1, "slot_layers": 1, "dropout": 0.1,
    });
    let mut header = serde_json::Map::new();
    header.insert(
        "__metadata__".into(),
        serde_json::json!({ "config": config.to_string(), "readings": readings }),
    );
    let mut data = Vec::new();
    for (name, shape, values) in tensors {
        let start = data.len();
        data.extend(values.iter().flat_map(|v| v.to_le_bytes()));
        header.insert(
            name,
            serde_json::json!({ "dtype": "F32", "shape": shape, "data_offsets": [start, data.len()] }),
        );
    }
    let start = data.len();
    data.extend(known);
    header.insert(
        "known".into(),
        serde_json::json!({ "dtype": "U8", "shape": [known.len()], "data_offsets": [start, data.len()] }),
    );
    let header = serde_json::Value::Object(header).to_string();
    let mut file = (header.len() as u64).to_le_bytes().to_vec();
    file.extend(header.as_bytes());
    file.extend(data);
    NeuralG2p::new(language, &file).unwrap()
}

#[test]
fn each_mark_has_one_form() {
    for (text, want) in [
        ("‘Hello there’, the boys’ bikes", "\"Hello there\", the boys' bikes"),
        ("Wait... what -- that--yes – no", "Wait… what — that — yes — no"),
        ("a well-known  \n thing", "a well-known thing"),
        ("cafe\u{301}, fac\u{327}ade, A\u{300}", "café, façade, À"),
        ("«Oi»", "\"Oi\""),
        ("a soft\u{ad}hyphen", "a softhyphen"),
    ] {
        assert_eq!(clean(text), want);
    }
}

#[test]
fn a_given_word_has_its_phonemes_and_the_other_words_stay() {
    let mut g2p = letters(Language::English, "{}", &ALL);
    for (text, want) in [
        ("say it", "say it"),
        ("say [it](/xyz/)", "say xyz"),
        ("[say](/x y/), it.", "x y, it."),
        ("\"[say](/x/)\" it", "\"x\" it"),
        ("‘[say](/x/)’ it", "\"x\" it"),
        ("a [b.c](/x/) d", "a x d"),
        ("a [b](/x/)-c d", "a x-c d"),
        ("[a](/x/) [b](/y/) [c](/z/)", "x y z"),
        // The sentences are read one by one.
        ("a b. [c](/x/)? — d", "a b. x? — d"),
        ("a b. [c](/x/) d", "a b. x d"),
        ("[Б](/x/) a", "x a"),
        ("", ""),
    ] {
        assert_eq!(g2p.read(text).unwrap().phonemes, want, "{text}");
    }
}

#[test]
fn the_possessive_and_the_titles_are_english() {
    let list = r#"{"lead": ["lzd", "leqd"]}"#;
    let read = |language, text: &str| letters(language, list, &ALL).read(text).unwrap().phonemes;
    assert_eq!(read(Language::English, "a Mr. lead's it"), "a r leqdz it");
    assert_eq!(read(Language::Portuguese, "a Mr. lead's it"), "a r. lead's it");
}

#[test]
fn a_word_of_the_list_has_one_of_its_pronunciations() {
    let mut g2p = letters(Language::English, r#"{"lead": ["lzd", "leqd"], "bass": ["bq"]}"#, &ALL);
    // The one that fits the slots best, with the marks around the word.
    assert_eq!(g2p.read("the \"lead\", or lead.").unwrap().phonemes, "the \"leqd\", or leqd.");
    assert_eq!(g2p.read("a bass's place").unwrap().phonemes, "a bqz place");
    // A given word is not looked up.
    assert_eq!(g2p.read("[lead](/x/) lead").unwrap().phonemes, "x leqd");
}

/// The model gives letters, and few of its words can be a word: "t" has no vowel.
#[test]
fn a_word_that_can_be_wrong_is_a_guess() {
    let guesses = |g2p: &mut NeuralG2p, text: &str| {
        let read = g2p.read(text).unwrap().guesses;
        read.into_iter().map(|g| (g.doubt, g.word, g.phonemes)).collect::<Vec<_>>()
    };
    let guess = |doubt, word: &str, phonemes: &str| (doubt, word.to_string(), phonemes.to_string());
    let mut new = letters(Language::English, "{}", &[0; 8]);
    assert_eq!(
        guesses(&mut new, "(bit), [it](/x/) \"it's\""),
        [guess(Doubt::New, "bit", "bit"), guess(Doubt::New, "it's", "it's")]
    );
    // The filter of "cut" and "US": bits from the 64-bit FNV-1a hash.
    let filter = |names: &[&str]| {
        let mut table = [0u8; 64];
        for name in names {
            let mut hash = 0xcbf2_9ce4_8422_2325_u64;
            for byte in name.bytes() {
                hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
            }
            for n in 0..7 {
                let bit = ((hash & 0xffff_ffff) + n * (hash >> 32)) % 512;
                table[bit as usize / 8] |= 1 << (bit % 8);
            }
        }
        table
    };
    let mut some = letters(Language::English, "{}", &filter(&["cut", "US"]));
    let new: Vec<String> = guesses(&mut some, "cut Cut cut's cuts US us US's")
        .into_iter()
        .filter(|g| g.0 == Doubt::New)
        .map(|g| g.1)
        .collect();
    assert_eq!(new, ["cuts", "us"]);
    // A known word with a shape that no word has.
    let mut known = letters(Language::English, "{}", &ALL);
    assert_eq!(guesses(&mut known, "bit bt"), [guess(Doubt::Unsure, "bt", "bt")]);
}

#[test]
fn a_file_that_is_not_a_model_is_an_error() {
    let error = NeuralG2p::new(Language::English, b"{}").err().unwrap();
    assert_eq!(error, "the G2P model is truncated in its header length");
}

/// The phonemes and the guesses of Python (`tools/export_neural_parity.py`) for each text of a
/// file in `data/`. Then each word of the texts as a given word with the sound `given`: only the
/// phonemes of that word change.
fn matches_python(language: Language, rows: &str, given: &str) {
    let path = std::env::var("AULA_G2P_MODEL").unwrap();
    let mut g2p = NeuralG2p::new(language, &std::fs::read(path).unwrap()).unwrap();
    let (mut count, mut wrong) = (0, Vec::new());
    for line in rows.lines() {
        let [text, want, doubts] = line.split('\t').collect::<Vec<_>>()[..] else {
            panic!("{line}")
        };
        let read = g2p.read(text).unwrap();
        let guesses = read.guesses.iter().map(|g| {
            let doubt = if g.doubt == Doubt::New { "new" } else { "unsure" };
            format!("{doubt} {} {}", g.word, g.phonemes)
        });
        assert_eq!(guesses.collect::<Vec<_>>().join("|"), doubts, "{text}");
        assert_eq!(read.phonemes, want, "{text}");
        // Beside another script the model can cut a word in two.
        if text.chars().any(|c| c.is_alphabetic() && c > '\u{24f}') {
            continue;
        }
        // A word with no small vowel ("XXI", "fps") can have the sounds of more than one word.
        let words = text.split(' ').filter(|w| w.len() > 1 && w.chars().all(char::is_alphabetic));
        for word in words.filter(|w| w.contains(|c| "aeiouyáéíóúâêôãõü".contains(c))) {
            let at = word.as_ptr() as usize - text.as_ptr() as usize;
            let (before, after) = (&text[..at], &text[at + word.len()..]);
            let got = g2p.read(&format!("{before}[{word}](/{given}/){after}")).unwrap().phonemes;
            let (left, right) = got.split_once(given).unwrap();
            let old = want.strip_prefix(left).and_then(|rest| rest.strip_suffix(right));
            count += 1;
            if old.is_none_or(|old| old.is_empty() || old.contains(' ')) {
                wrong.push(format!("{text}\n  {word}\n  {want}\n  {got}"));
            }
        }
    }
    assert!(wrong.is_empty(), "{} of {count}:\n{}", wrong.len(), wrong.join("\n"));
}

#[test]
#[ignore = "needs the English model of aula-voice: AULA_G2P_MODEL=<g2p.safetensors>"]
fn english_matches_python() {
    matches_python(Language::English, include_str!("data/neural_en.tsv"), "ɒɒ");
}

#[test]
#[ignore = "needs the Portuguese model of aula-voice: AULA_G2P_MODEL=<g2p.safetensors>"]
fn portuguese_matches_python() {
    matches_python(Language::Portuguese, include_str!("data/neural_pt.tsv"), "ɲɲ");
}

#[test]
#[ignore = "needs the Spanish model of aula-voice: AULA_G2P_MODEL=<g2p.safetensors>"]
fn spanish_matches_python() {
    matches_python(Language::Spanish, include_str!("data/neural_es.tsv"), "ɲɲ");
}
