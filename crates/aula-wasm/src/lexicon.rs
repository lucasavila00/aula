//! aula's pronunciation lexicon: the words and the symbols that misaki reads badly.
//!
//! It changes the text before misaki's G2P reads it (`text::phonemize`), so the CLI, `aula web`
//! and the browser use the same lexicon. misaki's data does not change, so the parity tests of
//! aula-g2p stay as they are. Issue #438 started it, and issue #460 measured the words of the
//! videos and of a course to find more.
//!
//! - A word of [`WORDS`] (any case) or of [`CASED`] (this case only) becomes misaki's inline
//!   form `[word](/phonemes/)`. The match is the whole word. A plural of a word that ends in a
//!   capital letter (`IDEs`) gets the phonemes of the word and `s`.
//! - A file name (`join.onnx`, `package.json`, `Node.js`) is said with "dot" between its parts,
//!   and an extension (`.ts`) with "dot" before it. Each part can be a word of the table. A dot
//!   at the end of a word ends a sentence, and it stays.
//! - A symbol alone ([`SYMBOLS`]: `≤`, `=>`, `#`, `∑`) is said as words.
//! - A unit after a number ([`UNITS`]: `50 ms`, `8GB`, `25°C`) is said as words, and most units
//!   alone too (`in ms`).
//! - Some forms of numbers and maths are said as words: a power (`x²`, `10⁻³`), a function
//!   (`f(x)`, `f'(x)`), a factorial (`n!`), a fraction (`3/4`; not `03/04`, which is said with
//!   "slash"), a time (`9:30am`), a date
//!   (`2026-12-02`), a size (`1920x1080`), an amount (`$1.5M`) and a number that ends in `.0`.
//!
//! A text that the lexicon changes has one space between its words (misaki puts an inline form
//! on the wrong word after a new line, a tab or two spaces), and round brackets in place of
//! square ones (misaki's inline form would take them).
//!
//! A word keeps its place in the word timings: the narrator reads each word of a cue alone with
//! the same phonemizer (`timesOfWords`), so the lexicon gives it the same phonemes there. Only a
//! unit after a number depends on the word before it: `1 ms` is "millisecond", and `ms` alone
//! is "milliseconds". A unit that is said as words only after a number (`2 s`, `5 min`) has
//! misaki's reading alone, and the alignment of the word timings gives it the sounds of its
//! words.

/// Each word, in lower case, and its phonemes. The match has any case. The phonemes use misaki's
/// symbols (`A` = eɪ, `I` = aɪ, `Q` = əʊ, `W` = aʊ, `Y` = ɔɪ), and each symbol is in Kokoro's
/// token table. The standard is British English, as a teacher says the word in a lesson. Issues
/// #438 and #460 have the source of each entry.
const WORDS: &[(&str, &str)] = &[
    // "arc cos", "arc sine", "arc tan", not "arcoz", "arksin", "arktan".
    ("arccos", "ˈɑːk kˈɒz"),
    ("arcsin", "ˈɑːk sˈIn"),
    ("arctan", "ˈɑːk tˈan"),
    // "arg max", "arg min", not "ogmax".
    ("argmax", "ˈɑːɡ mˈaks"),
    ("argmin", "ˈɑːɡ mˈɪn"),
    // "ber-NOO-lee", not "ber-NOO-ee".
    ("bernoulli", "bəːnˈuːli"),
    // "bind gen" (wasm-bindgen), not "bin-jen".
    ("bindgen", "bˈInd ʤˈɛn"),
    // "KOH-shee", not "KAW-chee".
    ("cauchy", "kˈQʃi"),
    // "change log", not "C H A N G E L O G".
    ("changelog", "ʧˈAnʤ lˈɒɡ"),
    // "CON-fig" (stress on the first syllable), not eSpeak NG's "con-FIG".
    ("config", "kˈɒnfɪɡ"),
    ("configs", "kˈɒnfɪɡz"),
    // "koz", the maths function, not "koss".
    ("cos", "kˈɒz"),
    // "cosec", not "C S C".
    ("csc", "kˈQsɛk"),
    // "cooda", not "C U D A".
    ("cuda", "kˈuːdə"),
    // "DEE-no", not "di-NO".
    ("deno", "dˈiːnQ"),
    // "docker file", not "docafile".
    ("dockerfile", "dˈɒkə fˈIl"),
    // "EE-num", not "i-NUM".
    ("enum", "ˈiːnəm"),
    // "E S build", not "esbild".
    ("esbuild", "ˌiːˌɛs bˈɪld"),
    // "E S lint", not "eez lint".
    ("eslint", "ˌiːˈɛs lˈɪnt"),
    // "gigaflops", not "G F L O P S".
    ("gflops", "ɡˈɪɡəflɒps"),
    // "GOO-id", not "gid".
    ("guid", "ɡˈuːɪd"),
    // "hertz", not "H Z".
    ("hz", "hˈɜːts"),
    // "I D E", not "eyed".
    ("ide", "ˌIdˌiːˈiː"),
    // "I triple E", not "I E E E".
    ("ieee", "ˌI tɹˈɪpᵊl ˈiː"),
    // "I O", not "Iowa".
    ("io", "ˌIˈQ"),
    // "I P V four", not "ipv four".
    ("ipv4", "ˌIpˌiːvˈiː fˈɔː"),
    ("ipv6", "ˌIpˌiːvˈiː sˈɪks"),
    // "I size", not "is-ize".
    ("isize", "ˈI sˈIz"),
    // "jason", not "J S O N".
    ("json", "ʤˈAsᵊn"),
    // "jason L", not "J S O N L".
    ("jsonl", "ʤˈAsᵊn ˈɛl"),
    // "jupiter", not "jup-eye-ter".
    ("jupyter", "ʤˈuːpɪtə"),
    // "kah-tek", not "kah tee ex".
    ("katex", "kˈatɛk"),
    // "kilohertz", not "K H Z".
    ("khz", "kˈɪlQhəːts"),
    // "KO-ko-ro", not "ko-KO-ro".
    ("kokoro", "kˈQkəɹQ"),
    // "cube control", not "cubectal".
    ("kubectl", "kjˈuːb kəntɹˈQl"),
    // "la-GRAHNZH", not "LAG-range".
    ("lagrange", "ləɡɹˈɑːnʒ"),
    // "la-PLAHSS", not "LAP-lace".
    ("laplace", "ləplˈɑːs"),
    // "LIBE-nits", not "LAYB-niz".
    ("leibniz", "lˈIbnɪts"),
    // "make file", not "makeful".
    ("makefile", "mˈAk fˈIl"),
    // "mat lab", not "M A T L A B".
    ("matlab", "mˈat lˌab"),
    // "mat plot lib", not "mapletlib".
    ("matplotlib", "mˈat plˈɒt lˈɪb"),
    // "mute" (Rust), not "moot".
    ("mut", "mjˈuːt"),
    // "my pie", not "my pee".
    ("mypy", "mˈI pˈI"),
    // "NER-ta", not "no there".
    ("noether", "nˈɜːtə"),
    // "onyx", not "O N N X" or "ongks".
    ("onnx", "ˈɒnɪks"),
    // "ox format", as rustfmt.
    ("oxfmt", "ˈɒks fˈɔːmat"),
    // "pip X", not "pips".
    ("pipx", "pˈɪp ˈɛks"),
    // "PWAH-son", not "poison".
    ("poisson", "pwˈɑːsɒn"),
    // "print line", not "println".
    ("println", "pɹˈɪnt lˈIn"),
    // "pie test", not "pitest".
    ("pytest", "pˈI tˈɛst"),
    // "cute", not "Q T".
    ("qt", "kjˈuːt"),
    // "ra-MAH-nu-jan".
    ("ramanujan", "ɹəmˈɑːnʊʤən"),
    // "read me", not "R E A D M E".
    ("readme", "ɹˈiːd mˌiː"),
    // "REDD-iss", not "ridd-ies".
    ("redis", "ɹˈɛdɪs"),
    // "RAY-loo", not "R E L U".
    ("relu", "ɹˈAluː"),
    // "rust C", not "rustk".
    ("rustc", "ɹˈʌst sˈiː"),
    // "rust format", not "rustfmt".
    ("rustfmt", "ɹˈʌst fˈɔːmat"),
    // "SKAH-la", not "scalar".
    ("scala", "skˈɑːlə"),
    // "SER-dee", not "serd".
    ("serde", "sˈɜːdi"),
    // "SPAY-see", not "spa sigh".
    ("spacy", "spˈA sˌiː"),
    // "signum", not "S G N".
    ("sgn", "sˈɪɡnəm"),
    // "SIM-dee", not "S I M D".
    ("simd", "sˈɪmdiː"),
    // "sine", the maths function, not "sin".
    ("sin", "sˈIn"),
    // "shine", not "sin".
    ("sinh", "ʃˈIn"),
    // "spear" (SPIR-V), not "S P I R".
    ("spir", "spˈɪə"),
    // "square root", not "S Q R T".
    ("sqrt", "skwˈɛː ɹˈuːt"),
    // "standard error", "standard in", "standard out", not "S T D err".
    ("stderr", "stˈandəd ˈɛɹə"),
    ("stdin", "stˈandəd ˈɪn"),
    ("stdout", "stˈandəd ˈWt"),
    // "than", not "tan".
    ("tanh", "θˈan"),
    // "teraflops", not "T F L O P S".
    ("tflops", "tˈɛɹəflɒps"),
    // "to do", not "T O D O".
    ("todo", "tˈuː dˈuː"),
    // "TOM-el", not "T O M L".
    ("toml", "tˈɒmᵊl"),
    // "T S config", not "tee-skonfig".
    ("tsconfig", "tˌiːˈɛs kˈɒnfɪɡ"),
    // "unit test", not "unitist".
    ("unittest", "jˈuːnɪt tˈɛst"),
    // "U size", not "use-ize".
    ("usize", "jˈuː sˈIz"),
    // "V env", not "venv".
    ("venv", "vˈiː ˈɛnv"),
    // "ver-SELL", not "versatile".
    ("vercel", "vəːsˈɛl"),
    // "virtual env".
    ("virtualenv", "vˈɜːʧʊəl ˈɛnv"),
    // "veet", not "vite".
    ("vite", "vˈiːt"),
    // "VEE-test", not "VYE-test".
    ("vitest", "vˈiːtɛst"),
    // "wazzy", not "W A S I".
    ("wasi", "wˈɒzi"),
    // "wazzum", not "W A S M".
    ("wasm", "wˈɒzəm"),
    // "wave", not "W A V".
    ("wav", "wˈAv"),
    // "YAM-el", not "W Y A M L" or "IM-el".
    ("yaml", "jˈamᵊl"),
    ("yml", "jˈamᵊl"),
];

/// The words that match only in this case: in another case they are other words (`Mr`, `cap`,
/// `nan`, `os`).
const CASED: &[(&str, &str)] = &[
    // "A S P" (ASP.NET), not "asp".
    ("ASP", "ˌAˌɛspˈiː"),
    // "A W S", not "awes".
    ("AWS", "ˌAdˌʌbᵊljuːˈɛs"),
    // "burt", not "B E R T".
    ("BERT", "bˈɜːt"),
    // "cap" (the CAP theorem), not "C A P".
    ("CAP", "kˈap"),
    // "fin-ma", not "F I N M A".
    ("FINMA", "fˈɪnmə"),
    // "jacks", not "J A X".
    ("JAX", "ʤˈaks"),
    // "M R" (a merge request), not "mister".
    ("MR", "ˌɛmˈɑː"),
    // "nan", not "N A N".
    ("NaN", "nˈan"),
    // "O S", not "oss".
    ("OS", "ˌQˈɛs"),
    // "quick", not "Q U I C".
    ("QUIC", "kwˈɪk"),
    // "tek", not "T E X".
    ("TeX", "tˈɛk"),
];

/// A symbol alone, between spaces, and its words. A symbol in a word (`a<b`) does not change.
const SYMBOLS: &[(&str, &str)] = &[
    ("!=", "not equal to"),
    ("!==", "not equal to"),
    ("#", "hash"),
    ("$", "dollar"),
    ("&&", "and"),
    ("*", "times"),
    ("++", "plus plus"),
    ("->", "arrow"),
    ("<", "less than"),
    ("=>", "arrow"),
    (">", "greater than"),
    ("@", "at"),
    ("C#", "C sharp"),
    ("F#", "F sharp"),
    ("||", "or"),
    ("~", "tilde"),
    ("£", "pound"),
    ("¥", "yen"),
    ("¬", "not"),
    ("°C", "degrees Celsius"),
    ("°F", "degrees Fahrenheit"),
    ("·", "dot"),
    ("÷", "divided by"),
    ("χ", "chi"),
    ("′", "prime"),
    ("″", "double prime"),
    ("⇒", "implies"),
    ("⇔", "if and only if"),
    ("∀", "for all"),
    ("∂", "partial"),
    ("∃", "there exists"),
    ("∅", "empty set"),
    ("∇", "nabla"),
    ("∈", "in"),
    ("∉", "not in"),
    ("∏", "product"),
    ("∑", "sum"),
    ("∓", "minus or plus"),
    ("∧", "and"),
    ("∨", "or"),
    ("∩", "intersection"),
    ("∪", "union"),
    ("⊂", "subset of"),
    ("⊆", "subset of or equal to"),
];

/// A unit, its words for one and for more, and true when it is said as words alone too. A unit
/// that can be another word alone (`s`, `min`, `%`) is said as words only after a number. The
/// others are words alone too (`in ms`, `the MB`), so the narrator reads the same phonemes in the
/// cue and in the word alone (the word timings). misaki reads `MHz` and `GHz` well, and the table
/// of words has `Hz` and `kHz`, so they are not here.
const UNITS: &[(&str, &str, &str, bool)] = &[
    ("%", "percent", "percent", false),
    ("°C", "degree Celsius", "degrees Celsius", false),
    ("°F", "degree Fahrenheit", "degrees Fahrenheit", false),
    ("GB", "gigabyte", "gigabytes", true),
    ("GiB", "gibibyte", "gibibytes", true),
    ("KB", "kilobyte", "kilobytes", true),
    ("KiB", "kibibyte", "kibibytes", true),
    ("MB", "megabyte", "megabytes", true),
    ("MiB", "mebibyte", "mebibytes", true),
    ("TB", "terabyte", "terabytes", true),
    ("cm", "centimetre", "centimetres", true),
    ("dB", "decibel", "decibels", true),
    ("kB", "kilobyte", "kilobytes", true),
    ("kg", "kilogram", "kilograms", true),
    ("km", "kilometre", "kilometres", true),
    ("mA", "milliamp", "milliamps", true),
    ("mAh", "milliamp hour", "milliamp hours", true),
    ("mg", "milligram", "milligrams", true),
    ("min", "minute", "minutes", false),
    ("ml", "millilitre", "millilitres", true),
    ("mL", "millilitre", "millilitres", true),
    ("mm", "millimetre", "millimetres", true),
    ("ms", "millisecond", "milliseconds", true),
    ("ns", "nanosecond", "nanoseconds", true),
    ("px", "pixel", "pixels", true),
    ("s", "second", "seconds", false),
    ("µs", "microsecond", "microseconds", true),
];

/// The phonemes of a word of the tables.
fn phonemes_of(word: &str) -> Option<&'static str> {
    CASED
        .iter()
        .find(|(w, _)| *w == word)
        .or_else(|| WORDS.iter().find(|(w, _)| w.eq_ignore_ascii_case(word)))
        .map(|(_, p)| *p)
}

/// The phonemes of a word of the tables, or of the plural of one that ends in a capital letter
/// (`IDEs`, `GUIDs`).
fn entry(word: &str) -> Option<String> {
    if let Some(p) = phonemes_of(word) {
        return Some(p.to_string());
    }
    let stem = word.strip_suffix('s')?;
    if !stem.ends_with(|c: char| c.is_ascii_uppercase()) {
        return None;
    }
    let p = phonemes_of(stem)?;
    Some(format!("{p}{}", possessive(p)))
}

/// The phonemes of the possessive `'s` after `phonemes`, as misaki gives them.
fn possessive(phonemes: &str) -> &'static str {
    match phonemes.chars().last() {
        Some(c) if "ptkfθ".contains(c) => "s",
        Some(c) if "szʃʒʧʤ".contains(c) => "ɪz",
        _ => "z",
    }
}

/// One word of the text and its possessive `'s` (or nothing): the word as misaki must read it.
/// The `'s` goes inside the inline form, so misaki does not read the word a second time. With
/// `inline` false, the word stays as it is.
fn word(word: &str, s: &str, inline: bool) -> String {
    match entry(word) {
        Some(p) if inline && s.is_empty() => format!("[{word}](/{p}/)"),
        Some(p) if inline => format!("[{word}{s}](/{p}{}/)", possessive(&p)),
        _ => format!("{word}{s}"),
    }
}

/// True when every part of a dotted name has two or more characters and a letter. So
/// `package.json` and `Node.js` are file names, but `e.g`, `U.S` and `3.5` are not.
fn is_file_name(parts: &[&str]) -> bool {
    parts.len() > 1
        && parts.iter().all(|p| p.chars().count() > 1 && p.chars().any(char::is_alphabetic))
}

/// A run of letters, digits and dots, with no dot at its two ends, and its possessive `'s`.
fn name(run: &str, s: &str, inline: bool) -> String {
    let parts: Vec<&str> = run.split('.').collect();
    if is_file_name(&parts) {
        let last = parts.len() - 1;
        let said: Vec<String> = parts
            .iter()
            .enumerate()
            .map(|(i, p)| word(p, if i == last { s } else { "" }, inline))
            .collect();
        said.join(" dot ")
    } else {
        word(run, s, inline)
    }
}

const APOSTROPHES: [char; 2] = ['\'', '’'];

/// The marks that can come before a word in the inline form. After other marks, misaki puts
/// the inline form on the wrong word.
const OPENING: &str = "(\"“‘'«";

/// The marks that can end a token after a word: a full stop, a comma, a closing mark.
const CLOSING: &str = ".,;:?)\"”’'»";

/// The possessive `'s` at the start of `after`, or nothing.
fn possessive_at(after: &str) -> &str {
    let mut next = after.chars();
    match (next.next(), next.next(), next.next()) {
        (Some(a), Some('s'), c)
            if APOSTROPHES.contains(&a)
                && !c.is_some_and(|c| c.is_alphanumeric() || APOSTROPHES.contains(&c)) =>
        {
            &after[..a.len_utf8() + 1]
        }
        _ => "",
    }
}

/// One token of the text (no spaces in it). A word of the table gets the inline form only when
/// it is the first word of the token, after opening marks only, and no other word is joined to
/// it (a hyphen can join one: `ONNX-based`). Elsewhere (`x(ONNX`, `a/ONNX`, `ONNX'll`) misaki
/// puts the inline form on the wrong word, so the word stays as misaki reads it.
fn token(token: &str) -> String {
    let mut out = String::with_capacity(token.len());
    let mut rest = token;
    let mut first = true;
    while let Some(start) = rest.find(char::is_alphanumeric) {
        let before = &rest[..start];
        out.push_str(before);
        rest = &rest[start..];
        let end = rest.find(|c: char| !(c.is_alphanumeric() || c == '.')).unwrap_or(rest.len());
        // A dot at the end is a full stop, not a part of the name.
        let core = rest[..end].trim_end_matches('.');
        let after = &rest[core.len()..];
        let s = possessive_at(after);
        let tail = &after[s.len()..];
        let inline = first
            && before.chars().all(|c| OPENING.contains(c))
            && (tail.starts_with('-') || !tail.chars().any(char::is_alphanumeric));
        let s = if inline { s } else { "" };
        out.push_str(&name(core, s, inline));
        rest = &after[s.len()..];
        first = false;
    }
    out.push_str(rest);
    out
}

/// A token with hyphens (`wasm-bindgen`) whose second or later part is a word of the table:
/// its parts as words, since the inline form can only be on the first word of a token. Other
/// tokens go to [`token`] whole (`ONNX-based`, `SHA-256`).
fn hyphens(t: &str) -> String {
    let parts: Vec<&str> = t.split('-').collect();
    let later = |p: &&str| entry(p.trim_end_matches(|c| CLOSING.contains(c))).is_some();
    if parts.len() > 1 && parts.iter().skip(1).any(later) && parts.iter().all(|p| !p.is_empty()) {
        parts.into_iter().map(token).collect::<Vec<_>>().join(" ")
    } else {
        token(t)
    }
}

/// The opening marks, the middle and the closing marks of a token. A closing bracket stays in
/// the middle when the middle opens it (`f(x)`).
fn marks(t: &str) -> (&str, &str, &str) {
    let core = t.trim_start_matches(|c| OPENING.contains(c));
    let lead = &t[..t.len() - core.len()];
    let mut end = core.len();
    while let Some(c) = core[..end].chars().last() {
        let open = core[..end].matches('(').count() >= core[..end].matches(')').count();
        if !CLOSING.contains(c) || (c == ')' && open) {
            break;
        }
        end -= c.len_utf8();
    }
    (lead, &core[..end], &core[end..])
}

/// The length of the number at the start of `t` (`-1,500.25`), or 0.
fn number_len(t: &str) -> usize {
    let sign = t.strip_prefix(['-', '−']).map_or(0, |rest| t.len() - rest.len());
    let body = &t[sign..];
    if !body.starts_with(|c: char| c.is_ascii_digit()) {
        return 0;
    }
    let mut end = body.find(|c: char| !(c.is_ascii_digit() || c == ',')).unwrap_or(body.len());
    let int = body[..end].trim_end_matches(',');
    end = int.len();
    if let Some(frac) = body[end..].strip_prefix('.') {
        let digits = frac.find(|c: char| !c.is_ascii_digit()).unwrap_or(frac.len());
        if digits > 0 {
            end += 1 + digits;
        }
    }
    sign + end
}

/// True when the whole of `t` is one number.
fn is_number(t: &str) -> bool {
    !t.is_empty() && number_len(t) == t.len()
}

/// The words of a unit that is said as words alone (`in ms`).
fn unit_alone(u: &str) -> Option<String> {
    UNITS
        .iter()
        .find(|(symbol, .., alone)| *alone && *symbol == u)
        .map(|(_, _, more, _)| more.to_string())
}

/// The words of a unit after the number `n`: one or more.
fn unit(n: &str, u: &str) -> Option<&'static str> {
    let (_, one, more, _) = UNITS.iter().find(|(symbol, ..)| *symbol == u)?;
    Some(if matches!(n, "1" | "-1" | "−1") { one } else { more })
}

/// A number and a unit with no space (`50ms`, `8GB`, `24kHz`): the number and the words of the
/// unit. `s` joined to a number is a unit only after a decimal point (`0.8s`), so `1990s` and
/// `3s` do not change.
fn number_and_unit(t: &str) -> Option<String> {
    let n = number_len(t);
    let (num, u) = t.split_at(n);
    if n == 0 || u.is_empty() {
        return None;
    }
    if u == "s" && !num.contains('.') {
        return None;
    }
    if let Some(words) = unit(num, u) {
        return Some(format!("{num} {words}"));
    }
    match u {
        "Hz" | "kHz" => Some(format!("{num} {}", word(u, "", true))),
        "MHz" | "GHz" => Some(format!("{num} {u}")),
        _ => None,
    }
}

/// The words of a run of superscript characters: `²` is "squared", `³` "cubed", and others
/// "to the power of" the number (`⁻³`, `ⁿ`).
fn power(run: &str) -> Option<String> {
    let said: String = run
        .chars()
        .map(|c| match c {
            '⁰' => Some("0"),
            '¹' => Some("1"),
            '²' => Some("2"),
            '³' => Some("3"),
            '⁴' => Some("4"),
            '⁵' => Some("5"),
            '⁶' => Some("6"),
            '⁷' => Some("7"),
            '⁸' => Some("8"),
            '⁹' => Some("9"),
            '⁻' => Some("minus "),
            'ⁿ' => Some("n"),
            _ => None,
        })
        .collect::<Option<String>>()?;
    Some(match said.as_str() {
        "2" => "squared".to_string(),
        "3" => "cubed".to_string(),
        _ => format!("to the power of {said}"),
    })
}

const SUPERSCRIPTS: &str = "⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿ";

/// The token with each power after a character said as words: `x²` is "x squared".
fn superscripts(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    let mut rest = t;
    while let Some(start) = rest.find(|c| SUPERSCRIPTS.contains(c)) {
        let end =
            rest[start..].find(|c| !SUPERSCRIPTS.contains(c)).map_or(rest.len(), |e| start + e);
        out.push_str(&rest[..start]);
        match power(&rest[start..end]) {
            Some(words) if start > 0 => {
                out.push(' ');
                out.push_str(&words);
                if end < rest.len() {
                    out.push(' ');
                }
            }
            _ => out.push_str(&rest[start..end]),
        }
        rest = &rest[end..];
    }
    out.push_str(rest);
    out
}

/// A function of one letter (`f(x)`, `f'(x)`, `P(A)`, `O(n²)`): "f of x", "f prime of x".
fn function(t: &str) -> Option<String> {
    let mut chars = t.chars();
    let f = chars.next().filter(char::is_ascii_alphabetic)?;
    let rest = chars.as_str();
    let primes = rest.chars().take_while(|c| matches!(c, '\'' | '′')).count();
    let arg = rest.trim_start_matches(['\'', '′']).strip_prefix('(')?.strip_suffix(')')?;
    if arg.is_empty() || arg.contains(['(', ')']) || primes > 2 {
        return None;
    }
    let prime = ["", " prime", " double prime"][primes.min(2)];
    let arg = superscripts(arg).split_whitespace().map(say_part).collect::<Vec<_>>().join(" ");
    Some(format!("{f}{prime} of {arg}"))
}

/// A proper fraction with a small denominator (`1/2`, `3/4`): "one half", "three quarters".
/// Others (`24/7`, `12/02/2026`) do not change. A part with a leading zero (`03/04`, `01/12`) is
/// a date or a code, not a fraction (issue #523): the digits stay as they are written, and the
/// slash is said as "slash".
fn fraction(t: &str) -> Option<String> {
    let (a, b) = t.split_once('/')?;
    if a.starts_with('0') || b.starts_with('0') {
        return None;
    }
    let (a, b): (u32, u32) = (a.parse().ok()?, b.parse().ok()?);
    let names =
        ["half", "third", "quarter", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
    let name = names.get(usize::try_from(b).ok()?.checked_sub(2)?)?;
    if a == 0 || a >= b {
        return None;
    }
    let plural = if a > 1 { "s" } else { "" };
    Some(format!("{a} {name}{plural}"))
}

/// The digits of `s` as words: "03" is "zero three". misaki drops a leading zero of a number, so
/// the lexicon says the digits itself and the zeros stay.
fn digits_said(s: &str) -> String {
    const NAMES: [&str; 10] =
        ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
    s.chars()
        .filter_map(|c| c.to_digit(10).map(|d| NAMES[d as usize]))
        .collect::<Vec<_>>()
        .join(" ")
}

/// A pair of numbers with a slash whose one part has a leading zero (`03/04`, `01/12`): the
/// digits as they are written, with "slash" between them ("zero three slash zero four"). A
/// leading zero marks a date or a code, so the pair is not a fraction (issue #523). A pair with
/// no leading zero (`24/7`) does not change.
fn slash_pair(t: &str) -> Option<String> {
    let (a, b) = t.split_once('/')?;
    let digits = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit());
    (digits(a) && digits(b) && (a.starts_with('0') || b.starts_with('0')))
        .then(|| format!("{} slash {}", digits_said(a), digits_said(b)))
}

/// A time (`9:30`, `9:00am`, `14:00`): "9 30", "9 a.m.", "14 hundred". `9:00` is "9 o'clock",
/// and `9:05` is "9 oh 5".
fn time(t: &str) -> Option<String> {
    let lower = t.to_ascii_lowercase();
    let (clock, half) = match lower.strip_suffix("am").or_else(|| lower.strip_suffix("a.m.")) {
        Some(c) => (c, " AM"),
        None => match lower.strip_suffix("pm").or_else(|| lower.strip_suffix("p.m.")) {
            Some(c) => (c, " PM"),
            None => (lower.as_str(), ""),
        },
    };
    let (h, m) = clock.split_once(':')?;
    if h.is_empty() || h.len() > 2 || m.len() != 2 {
        return None;
    }
    let (hour, minute): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    if hour > 23 || minute > 59 {
        return None;
    }
    let minutes = match minute {
        0 if !half.is_empty() => String::new(),
        0 if hour <= 12 && !h.starts_with('0') => " o'clock".to_string(),
        0 => " hundred".to_string(),
        1..=9 => format!(" oh {minute}"),
        _ => format!(" {minute}"),
    };
    Some(format!("{hour}{minutes}{half}"))
}

/// A date in ISO form (`2026-12-02`): "2 December 2026".
fn date(t: &str) -> Option<String> {
    let mut parts = t.split('-');
    let (y, m, d) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() || y.len() != 4 || m.len() != 2 || d.len() != 2 {
        return None;
    }
    let (y, m, d): (u32, usize, u32) = (y.parse().ok()?, m.parse().ok()?, d.parse().ok()?);
    let months = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    let month = months.get(m.checked_sub(1)?)?;
    if !(1..=31).contains(&d) {
        return None;
    }
    Some(format!("{d} {month} {y}"))
}

/// A size (`1920x1080`, `1280×720`): "1920 by 1080".
fn size(t: &str) -> Option<String> {
    let (a, b) = t.split_once(['x', '×'])?;
    let digits = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit());
    (digits(a) && digits(b)).then(|| format!("{a} by {b}"))
}

/// An amount of dollars with a letter for its size (`$1.5M`, `$20k`): "1.5 million dollars".
fn amount(t: &str) -> Option<String> {
    let rest = t.strip_prefix('$')?;
    let n = number_len(rest);
    let size = match &rest[n..] {
        "k" | "K" => "thousand",
        "M" | "m" => "million",
        "B" | "bn" => "billion",
        _ => return None,
    };
    (n > 0).then(|| format!("{} {size} dollars", &rest[..n]))
}

/// A number that ends in `.0` (`2.0`): "2 point oh". misaki says only "2".
fn point_oh(t: &str) -> Option<String> {
    let int = t.strip_suffix(".0")?;
    (!int.is_empty() && int.chars().all(|c| c.is_ascii_digit())).then(|| format!("{int} point oh"))
}

/// A factorial of one letter (`n!`): "n factorial".
fn factorial(t: &str) -> Option<String> {
    let l = t.strip_suffix('!')?;
    (l.len() == 1 && l.chars().all(|c| c.is_ascii_lowercase())).then(|| format!("{l} factorial"))
}

/// An extension or a hidden file (`.ts`, `.tar.gz`, `.gitignore`): "dot" before each part.
fn extension(t: &str) -> Option<String> {
    let rest = t.strip_prefix('.')?;
    let ok = rest.starts_with(|c: char| c.is_ascii_alphabetic())
        && rest.chars().all(|c| c.is_alphanumeric() || c == '.')
        && !rest.ends_with('.')
        && !rest.contains("..");
    ok.then(|| {
        let parts: Vec<String> = rest.split('.').map(|p| word(p, "", true)).collect();
        format!("dot {}", parts.join(" dot "))
    })
}

/// A symbol of the table, as words.
fn symbol(t: &str) -> Option<&'static str> {
    SYMBOLS.iter().find(|(s, _)| *s == t).map(|(_, w)| *w)
}

/// A part of a token after its powers: a symbol, or a token.
fn say_part(t: &str) -> String {
    match symbol(t) {
        Some(words) => words.to_string(),
        None => hyphens(t),
    }
}

/// One token of the text, as misaki must read it. `before` is the token before it, if any.
fn say(t: &str, before: Option<&str>) -> String {
    let (lead, core, trail) = marks(t);
    // The number before a unit, with no mark after it.
    let number = before.map(marks).filter(|(_, n, end)| end.is_empty() && is_number(n));
    if let Some(words) = number.and_then(|(_, n, _)| unit(n, core)) {
        return format!("{lead}{words}{trail}");
    }
    if let Some(words) = symbol(t) {
        return words.to_string();
    }
    let rules: [&dyn Fn(&str) -> Option<String>; 11] = [
        &|c| symbol(c).map(str::to_string),
        &unit_alone,
        &number_and_unit,
        &function,
        &factorial,
        &fraction,
        &slash_pair,
        &time,
        &date,
        &|c| size(c).or_else(|| amount(c)).or_else(|| point_oh(c)),
        &extension,
    ];
    if let Some(said) = rules.iter().find_map(|rule| rule(core)).filter(|_| !core.is_empty()) {
        return format!("{lead}{said}{trail}");
    }
    superscripts(t).split_whitespace().map(say_part).collect::<Vec<_>>().join(" ")
}

/// The text with the lexicon's words in misaki's inline form, and its symbols, units and
/// numbers said as words.
///
/// A word that has misaki's inline form already (a `pronounce` word of a `say`, whose phonemes
/// can have spaces) stays as it is: it is one word, and the lexicon does not read it.
pub(crate) fn apply(text: &str) -> String {
    // misaki's inline form has square brackets: a square bracket of the text would take a part
    // of the text into the inline form. So a changed text has round brackets.
    let words: Vec<String> = aula_engine::words(text)
        .into_iter()
        .map(|w| {
            if aula_engine::has_inline_form(w) {
                w.to_string()
            } else {
                w.replace('[', "(").replace(']', ")")
            }
        })
        .collect();
    let said: Vec<String> = words
        .iter()
        .enumerate()
        .map(|(i, t)| {
            if aula_engine::has_inline_form(t) {
                t.clone()
            } else {
                say(t, i.checked_sub(1).map(|j| words[j].as_str()))
            }
        })
        .collect();
    if said == words {
        return text.to_string();
    }
    // misaki puts an inline form on the wrong word when a space that is not one plain space (a
    // new line, a tab, two spaces) comes before it. So a changed text has one space between
    // its words. The narrator reads a new line as a space too.
    said.join(" ")
}

/// `text` with each inline form `[word](/phonemes/)` replaced by its word.
fn written_words(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('[') {
        out.push_str(&rest[..open]);
        let tail = &rest[open..];
        let form = tail.find("](/").and_then(|mid| {
            let end = tail[mid + 3..].find("/)")?;
            Some((mid, mid + 3 + end + 2))
        });
        match form.filter(|(mid, _)| !tail[1..*mid].contains(char::is_whitespace)) {
            Some((mid, end)) => {
                out.push_str(&tail[1..mid]);
                rest = &tail[end..];
            }
            None => {
                out.push('[');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// The text that a voice that reads text speaks for each word of a cue (#934): `words` has, for
/// each written word, the words of its `{ say }` reading or the written word. The rules of this
/// lexicon that say a word as words (a unit, a symbol, a file name, a number form) apply to
/// it, as for aula-voice; a word of [`WORDS`] or [`CASED`] stays as written, since such a voice
/// cannot speak phonemes.
pub(crate) fn plain(words: &[String]) -> Vec<String> {
    let mut before: Option<&str> = None;
    words
        .iter()
        .map(|w| {
            let tokens: Vec<&str> = w.split_whitespace().collect();
            let said: Vec<String> = tokens
                .iter()
                .enumerate()
                .map(|(k, t)| {
                    let prev = if k == 0 { before } else { Some(tokens[k - 1]) };
                    if aula_engine::has_inline_form(t) {
                        written_words(t)
                    } else {
                        written_words(&say(t, prev))
                    }
                })
                .collect();
            before = tokens.last().copied().or(before);
            said.join(" ")
        })
        .collect()
}

// ---------- Brazilian Portuguese (#1429) ----------
//
// The Portuguese rules of this lexicon: they change the text before eSpeak NG `pt-br` reads it
// (`text::phonemize_pt_br`), so the CLI, `aula web` and the browser use the same rules. Only
// these rules run for pt-BR; no English rule above runs (no comma thousands, no "point oh", no
// fraction, time or ISO date), and no word of [`WORDS`]/[`CASED`] gets an inline form (those
// phonemes are English). eSpeak NG reads plain Portuguese numbers itself ("2024" is "dois mil e
// vinte e quatro", `1.024` and `3,5` included), so the tables say a number only with a unit, a
// symbol, a file name, a power, an amount in reais or a percent. A date and a time are written
// as words in the `say`; no rule reads them.

/// A symbol alone, between spaces, and its Portuguese words.
const PT_SYMBOLS: &[(&str, &str)] = &[
    ("!=", "diferente de"),
    ("#", "cerquilha"),
    ("->", "seta"),
    ("<", "menor que"),
    (">", "maior que"),
    ("=>", "seta"),
    ("∈", "pertence a"),
    ("∑", "soma"),
];

/// A unit in Portuguese, its words for one and for more, and true when it is said as words alone
/// too. A unit that can be another word alone (`s`, `min`, `m`, `%`, `h`) is said as words only
/// after a number.
const PT_UNITS: &[(&str, &str, &str, bool)] = &[
    ("%", "por cento", "por cento", false),
    ("°C", "grau Celsius", "graus Celsius", false),
    ("°F", "grau Fahrenheit", "graus Fahrenheit", false),
    ("GB", "gigabyte", "gigabytes", true),
    ("GHz", "gigahertz", "gigahertz", true),
    ("GiB", "gibibyte", "gibibytes", true),
    ("Hz", "hertz", "hertz", true),
    ("KB", "quilobyte", "quilobytes", true),
    ("KiB", "kibibyte", "kibibytes", true),
    ("MB", "megabyte", "megabytes", true),
    ("MHz", "megahertz", "megahertz", true),
    ("MiB", "mebibyte", "mebibytes", true),
    ("TB", "terabyte", "terabytes", true),
    ("cm", "centímetro", "centímetros", true),
    ("dB", "decibel", "decibéis", true),
    ("g", "grama", "gramas", false),
    ("h", "hora", "horas", false),
    ("kg", "quilograma", "quilogramas", true),
    ("km", "quilômetro", "quilômetros", true),
    ("km/h", "quilômetro por hora", "quilômetros por hora", false),
    ("kHz", "quilohertz", "quilohertz", true),
    ("m", "metro", "metros", false),
    ("mg", "miligrama", "miligramas", true),
    ("min", "minuto", "minutos", false),
    ("ml", "mililitro", "mililitros", true),
    ("mL", "mililitro", "mililitros", true),
    ("mm", "milímetro", "milímetros", true),
    ("ms", "milissegundo", "milissegundos", true),
    ("ns", "nanossegundo", "nanossegundos", true),
    ("px", "pixel", "pixels", true),
    ("s", "segundo", "segundos", false),
    ("µs", "microssegundo", "microssegundos", true),
];

/// The scale words after an amount in reais (`R$ 3,5 milhões`).
const PT_SCALES: &[&str] =
    &["mil", "milhão", "milhões", "bilhão", "bilhões", "trilhão", "trilhões"];

/// The length of the localized number at the start of `t` (`1.024`, `3,5`, `-2`), as Portuguese
/// and Spanish write it: digits with `.` as the thousands mark and `,` as the decimal mark, each
/// followed by a digit. 0 when there is none.
fn localized_number_len(t: &str) -> usize {
    let sign = t.strip_prefix(['-', '−']).map_or(0, |rest| t.len() - rest.len());
    let body = &t[sign..];
    if !body.starts_with(|c: char| c.is_ascii_digit()) {
        return 0;
    }
    let mut end = 0;
    let mut rest = body;
    loop {
        let digit =
            rest.chars().take_while(|c| c.is_ascii_digit()).map(char::len_utf8).sum::<usize>();
        if digit == 0 {
            break;
        }
        end += digit;
        rest = &body[end..];
        let mark = rest.chars().next().filter(|c| *c == '.' || *c == ',');
        let after = mark.map_or("", |c| &rest[c.len_utf8()..]);
        if mark.is_none() || !after.starts_with(|c: char| c.is_ascii_digit()) {
            break;
        }
        end += 1;
        rest = &body[end..];
    }
    sign + end
}

/// True when the whole of `t` is one localized number.
fn is_localized_number(t: &str) -> bool {
    !t.is_empty() && localized_number_len(t) == t.len()
}

/// True when the localized number `n` is one (`1`, `-1`), so its unit is singular.
fn is_one_localized(n: &str) -> bool {
    matches!(n, "1" | "-1" | "−1")
}

/// The Portuguese words of a unit after the number `n`: one or more.
fn unit_pt(n: &str, u: &str) -> Option<&'static str> {
    let (_, one, more, _) = PT_UNITS.iter().find(|(symbol, ..)| *symbol == u)?;
    Some(if is_one_localized(n) { one } else { more })
}

/// The Portuguese words of a unit that is said as words alone (`em ms`).
fn unit_alone_pt(u: &str) -> Option<String> {
    PT_UNITS
        .iter()
        .find(|(symbol, .., alone)| *alone && *symbol == u)
        .map(|(_, _, more, _)| more.to_string())
}

/// A Portuguese number and a unit with no space (`50ms`, `8GB`, `25°C`, `12%`): the number and
/// the words of the unit. `s` joined to a number is a unit only after a decimal comma (`0,8s`),
/// so `1990s` does not change.
fn number_and_unit_pt(t: &str) -> Option<String> {
    let n = localized_number_len(t);
    let (num, u) = t.split_at(n);
    if n == 0 || u.is_empty() {
        return None;
    }
    if u == "s" && !num.contains(',') {
        return None;
    }
    unit_pt(num, u).map(|words| format!("{num} {words}"))
}

/// An extension or a hidden file (`.ts`, `.tar.gz`): "ponto" before each part.
fn extension_pt(t: &str) -> Option<String> {
    let rest = t.strip_prefix('.')?;
    let ok = rest.starts_with(|c: char| c.is_alphabetic())
        && rest.chars().all(|c| c.is_alphanumeric() || c == '.')
        && !rest.ends_with('.')
        && !rest.contains("..");
    ok.then(|| format!("ponto {}", rest.replace('.', " ponto ")))
}

/// The words of a run of superscript characters in Portuguese: `²` is "ao quadrado", `³` "ao
/// cubo", and others "elevado a" the number (`⁻³` is "elevado a menos 3").
fn power_pt(run: &str) -> Option<String> {
    let said: String = run
        .chars()
        .map(|c| match c {
            '⁰' => Some("0"),
            '¹' => Some("1"),
            '²' => Some("2"),
            '³' => Some("3"),
            '⁴' => Some("4"),
            '⁵' => Some("5"),
            '⁶' => Some("6"),
            '⁷' => Some("7"),
            '⁸' => Some("8"),
            '⁹' => Some("9"),
            '⁻' => Some("menos "),
            'ⁿ' => Some("n"),
            _ => None,
        })
        .collect::<Option<String>>()?;
    let said = said.trim();
    Some(match said {
        "2" => "ao quadrado".to_string(),
        "3" => "ao cubo".to_string(),
        _ => format!("elevado a {said}"),
    })
}

/// The token `t` with each power after a character said as Portuguese words: `x²` is "x ao
/// quadrado".
fn superscripts_pt(t: &str) -> Option<String> {
    let start = t.find(|c| SUPERSCRIPTS.contains(c))?;
    let end = t[start..].find(|c| !SUPERSCRIPTS.contains(c)).map_or(t.len(), |e| start + e);
    if start == 0 {
        return None;
    }
    let words = power_pt(&t[start..end])?;
    let mut out = format!("{} {words}", &t[..start]);
    if end < t.len() {
        out.push(' ');
        out.push_str(&t[end..]);
    }
    // One power a token: a second run stays as written (eSpeak NG reads the digits).
    Some(out)
}

/// A symbol of the Portuguese table, as words.
fn symbol_pt(t: &str) -> Option<&'static str> {
    PT_SYMBOLS.iter().find(|(s, _)| *s == t).map(|(_, w)| *w)
}

/// One token of the text, as eSpeak NG `pt-br` must read it (`before` is the token before it,
/// for a unit after a number).
fn say_pt(t: &str, before: Option<&str>) -> String {
    let (lead, core, trail) = marks(t);
    if core.is_empty() {
        return t.to_string();
    }
    let number = before.map(marks).filter(|(_, n, end)| end.is_empty() && is_localized_number(n));
    if let Some(words) = number.and_then(|(_, n, _)| unit_pt(n, core)) {
        return format!("{lead}{words}{trail}");
    }
    if let Some(words) = symbol_pt(core) {
        return format!("{lead}{words}{trail}");
    }
    if let Some(rest) = core.strip_prefix("R$").filter(|r| is_localized_number(r)) {
        let real = if is_one_localized(rest) { "real" } else { "reais" };
        return format!("{lead}{rest} {real}{trail}");
    }
    if let Some(words) = unit_alone_pt(core) {
        return format!("{lead}{words}{trail}");
    }
    if let Some(said) = number_and_unit_pt(core) {
        return format!("{lead}{said}{trail}");
    }
    if let Some(said) = extension_pt(core) {
        return format!("{lead}{said}{trail}");
    }
    let parts: Vec<&str> = core.split('.').collect();
    if is_file_name(&parts) {
        return format!("{lead}{}{trail}", core.replace('.', " ponto "));
    }
    if let Some(said) = superscripts_pt(core) {
        return format!("{lead}{said}{trail}");
    }
    t.to_string()
}

/// The amount in reais of the token at `words[i]` (`R$` alone with the number at `words[i + 1]`,
/// or `R$20` joined in `joined`): the amount said as words and the tokens it takes. An optional
/// scale word after the number (`milhões`) goes before "de reais".
fn reais_amount(
    words: &[&str],
    i: usize,
    lead: &str,
    trail: &str,
    joined: Option<&str>,
) -> Option<(String, usize)> {
    let (num, num_trail, mut taken) = match joined {
        Some(num) => (num, trail, 1),
        None => {
            let next = words.get(i + 1)?;
            if aula_engine::has_inline_form(next) {
                return None;
            }
            let (nlead, ncore, ntrail) = marks(next);
            if !nlead.is_empty() || !is_localized_number(ncore) {
                return None;
            }
            (ncore, ntrail, 2)
        }
    };
    let mut said = format!("{lead}{num}");
    let mut trail = num_trail;
    if let Some(scale_token) = words.get(i + taken) {
        let (_, score, strail) = marks(scale_token);
        if PT_SCALES.contains(&score) && !aula_engine::has_inline_form(scale_token) {
            said.push(' ');
            said.push_str(score);
            said.push_str(" de reais");
            trail = strail;
            taken += 1;
            said.push_str(trail);
            return Some((said, taken));
        }
    }
    if is_one_localized(num) {
        said.push_str(" real");
    } else {
        said.push_str(" reais");
    }
    said.push_str(trail);
    Some((said, taken))
}

/// The text of a `pt-BR` root with the Portuguese rules of this lexicon said as words: a unit
/// after a number, a symbol alone, a file name, an extension, a power, an amount in reais and a
/// percent. A word with misaki's inline form already (a `pronounce` word) stays as it is, as in
/// [`apply`]. A changed text has one space between its words, as [`apply`] gives.
pub(crate) fn apply_pt(text: &str) -> String {
    let words: Vec<&str> = aula_engine::words(text);
    let mut said: Vec<String> = Vec::with_capacity(words.len());
    let mut i = 0;
    while i < words.len() {
        let t = words[i];
        if aula_engine::has_inline_form(t) {
            said.push(t.to_string());
            i += 1;
            continue;
        }
        let (lead, core, trail) = marks(t);
        // `R$` before its amount (`R$ 20`, `R$ 3,5 milhões`, `R$20`): the amount and "reais",
        // with the scale word before "de reais" (`3,5 milhões de reais`). eSpeak NG alone
        // reads `R$` as "real dólar".
        let joined = core.strip_prefix("R$").filter(|r| is_localized_number(r));
        if core == "R$" || joined.is_some() {
            let amount = reais_amount(&words, i, lead, trail, joined);
            match amount {
                Some((amount, taken)) => {
                    said.push(amount);
                    i += taken;
                    continue;
                }
                None => {
                    said.push(t.to_string());
                    i += 1;
                    continue;
                }
            }
        }
        said.push(say_pt(t, i.checked_sub(1).map(|j| words[j])));
        i += 1;
    }
    if said.iter().map(|s| s.as_str()).eq(words.iter().copied()) {
        return text.to_string();
    }
    said.join(" ")
}

/// The text that a voice that reads text speaks for each word of a `pt-BR` cue: the Portuguese
/// rules of [`say_pt`], as [`plain`] is for English.
pub(crate) fn plain_pt(words: &[String]) -> Vec<String> {
    let mut before: Option<&str> = None;
    words
        .iter()
        .map(|w| {
            let tokens: Vec<&str> = w.split_whitespace().collect();
            let said: Vec<String> = tokens
                .iter()
                .enumerate()
                .map(|(k, t)| {
                    let prev = if k == 0 { before } else { Some(tokens[k - 1]) };
                    if aula_engine::has_inline_form(t) {
                        written_words(t)
                    } else {
                        written_words(&say_pt(t, prev))
                    }
                })
                .collect();
            before = tokens.last().copied().or(before);
            said.join(" ")
        })
        .collect()
}

// ---------- Spanish (#1418) ----------
//
// The Spanish rules of this lexicon: they change the text before eSpeak NG `es-419` reads it
// (`text::phonemize_es_text`), so the CLI, `aula web` and the browser use the same rules. Only
// these rules run for `es-419`; no English rule above runs (no comma thousands, no "point oh", no
// fraction, time or ISO date), and no word of [`WORDS`]/[`CASED`] gets an inline form (those
// phonemes are English). eSpeak NG reads plain Spanish numbers itself ("2024" is "dos mil
// veinticuatro", `1.024` and `3,5` included), so the tables say a number only with a unit, a
// symbol, a file name, a power, an amount or a percent. A date and a time are written as words
// in the `say`; no rule reads them.

/// A symbol alone, between spaces, and its Spanish words. `$` and `US$` alone are the currency
/// words; with a number after them they are amounts ([`amount_es`]).
const ES_SYMBOLS: &[(&str, &str)] = &[
    ("!=", "distinto de"),
    ("#", "numeral"),
    ("$", "pesos"),
    ("->", "flecha"),
    ("<", "menor que"),
    (">", "mayor que"),
    ("=>", "flecha"),
    ("US$", "dólares"),
    ("∈", "pertenece a"),
    ("∑", "suma"),
];

/// A unit in Spanish, its words for one and for more, and true when it is said as words alone
/// too. A unit that can be another word alone (`s`, `min`, `m`, `%`, `h`) is said as words only
/// after a number.
const ES_UNITS: &[(&str, &str, &str, bool)] = &[
    ("%", "por ciento", "por ciento", false),
    ("°C", "grado Celsius", "grados Celsius", false),
    ("°F", "grado Fahrenheit", "grados Fahrenheit", false),
    ("GB", "gigabyte", "gigabytes", true),
    ("GHz", "gigahercio", "gigahercios", true),
    ("GiB", "gibibyte", "gibibytes", true),
    ("Hz", "hercio", "hercios", true),
    ("KB", "kilobyte", "kilobytes", true),
    ("KiB", "kibibyte", "kibibytes", true),
    ("MB", "megabyte", "megabytes", true),
    ("MHz", "megahercio", "megahercios", true),
    ("MiB", "mebibyte", "mebibytes", true),
    ("TB", "terabyte", "terabytes", true),
    ("cm", "centímetro", "centímetros", true),
    ("dB", "decibel", "decibeles", true),
    ("g", "gramo", "gramos", false),
    ("h", "hora", "horas", false),
    ("kg", "kilogramo", "kilogramos", true),
    ("km", "kilómetro", "kilómetros", true),
    ("km/h", "kilómetro por hora", "kilómetros por hora", false),
    ("kHz", "kilohercio", "kilohercios", true),
    ("m", "metro", "metros", false),
    ("mg", "miligramo", "miligramos", true),
    ("min", "minuto", "minutos", false),
    ("ml", "mililitro", "mililitros", true),
    ("mL", "mililitro", "mililitros", true),
    ("mm", "milímetro", "milímetros", true),
    ("ms", "milisegundo", "milisegundos", true),
    ("ns", "nanosegundo", "nanosegundos", true),
    ("px", "píxel", "píxeles", true),
    ("s", "segundo", "segundos", false),
    ("µs", "microsegundo", "microsegundos", true),
];

/// The scale words after an amount (`$ 3,5 millones`, `US$ 20 millones`).
const ES_SCALES: &[&str] =
    &["mil", "millón", "millones", "billón", "billones", "trillón", "trillones"];

/// The Spanish words of a unit after the number `n`: one or more.
fn unit_es(n: &str, u: &str) -> Option<&'static str> {
    let (_, one, more, _) = ES_UNITS.iter().find(|(symbol, ..)| *symbol == u)?;
    Some(if is_one_localized(n) { one } else { more })
}

/// The Spanish words of a unit that is said as words alone (`en ms`).
fn unit_alone_es(u: &str) -> Option<String> {
    ES_UNITS
        .iter()
        .find(|(symbol, .., alone)| *alone && *symbol == u)
        .map(|(_, _, more, _)| more.to_string())
}

/// A Spanish number and a unit with no space (`50ms`, `8GB`, `25°C`, `12%`, `10km/h`): the
/// number and the words of the unit. `s` joined to a number is a unit only after a decimal comma
/// (`0,8s`), so `1990s` does not change.
fn number_and_unit_es(t: &str) -> Option<String> {
    let n = localized_number_len(t);
    let (num, u) = t.split_at(n);
    if n == 0 || u.is_empty() {
        return None;
    }
    if u == "s" && !num.contains(',') {
        return None;
    }
    unit_es(num, u).map(|words| format!("{num} {words}"))
}

/// An extension or a hidden file (`.ts`, `.tar.gz`): "punto" before each part.
fn extension_es(t: &str) -> Option<String> {
    let rest = t.strip_prefix('.')?;
    let ok = rest.starts_with(|c: char| c.is_alphabetic())
        && rest.chars().all(|c| c.is_alphanumeric() || c == '.')
        && !rest.ends_with('.')
        && !rest.contains("..");
    ok.then(|| format!("punto {}", rest.replace('.', " punto ")))
}

/// The words of a run of superscript characters in Spanish: `²` is "al cuadrado", `³` "al cubo",
/// and others "elevado a" the number (`⁻³` is "elevado a menos 3").
fn power_es(run: &str) -> Option<String> {
    let said: String = run
        .chars()
        .map(|c| match c {
            '⁰' => Some("0"),
            '¹' => Some("1"),
            '²' => Some("2"),
            '³' => Some("3"),
            '⁴' => Some("4"),
            '⁵' => Some("5"),
            '⁶' => Some("6"),
            '⁷' => Some("7"),
            '⁸' => Some("8"),
            '⁹' => Some("9"),
            '⁻' => Some("menos "),
            'ⁿ' => Some("n"),
            _ => None,
        })
        .collect::<Option<String>>()?;
    let said = said.trim();
    Some(match said {
        "2" => "al cuadrado".to_string(),
        "3" => "al cubo".to_string(),
        _ => format!("elevado a {said}"),
    })
}

/// The token `t` with each power after a character said as Spanish words: `x²` is "x al cuadrado".
fn superscripts_es(t: &str) -> Option<String> {
    let start = t.find(|c| SUPERSCRIPTS.contains(c))?;
    let end = t[start..].find(|c| !SUPERSCRIPTS.contains(c)).map_or(t.len(), |e| start + e);
    if start == 0 {
        return None;
    }
    let words = power_es(&t[start..end])?;
    let mut out = format!("{} {words}", &t[..start]);
    if end < t.len() {
        out.push(' ');
        out.push_str(&t[end..]);
    }
    // One power a token: a second run stays as written (eSpeak NG reads the digits).
    Some(out)
}

/// A symbol of the Spanish table, as words.
fn symbol_es(t: &str) -> Option<&'static str> {
    ES_SYMBOLS.iter().find(|(s, _)| *s == t).map(|(_, w)| *w)
}

/// One token of the text, as eSpeak NG `es-419` must read it (`before` is the token before it,
/// for a unit after a number).
fn say_es(t: &str, before: Option<&str>) -> String {
    let (lead, core, trail) = marks(t);
    if core.is_empty() {
        return t.to_string();
    }
    let number = before.map(marks).filter(|(_, n, end)| end.is_empty() && is_localized_number(n));
    if let Some(words) = number.and_then(|(_, n, _)| unit_es(n, core)) {
        return format!("{lead}{words}{trail}");
    }
    if let Some(words) = symbol_es(core) {
        return format!("{lead}{words}{trail}");
    }
    if let Some(words) = unit_alone_es(core) {
        return format!("{lead}{words}{trail}");
    }
    if let Some(said) = number_and_unit_es(core) {
        return format!("{lead}{said}{trail}");
    }
    if let Some(said) = extension_es(core) {
        return format!("{lead}{said}{trail}");
    }
    let parts: Vec<&str> = core.split('.').collect();
    if is_file_name(&parts) {
        return format!("{lead}{}{trail}", core.replace('.', " punto "));
    }
    if let Some(said) = superscripts_es(core) {
        return format!("{lead}{said}{trail}");
    }
    t.to_string()
}

/// The amount of the token at `words[i]` (`US$` or `$` alone with the number at `words[i + 1]`,
/// or the sign joined to its number in `joined`): the amount said as words and the tokens it
/// takes. `one` and `more` are the currency words for one and for more. An optional scale word
/// after the number (`millones`) goes before "de" and the currency in plural (`3,5 millones de
/// pesos`, `3,5 millones de dólares`).
fn amount_es(
    words: &[&str],
    i: usize,
    lead: &str,
    trail: &str,
    joined: Option<&str>,
    one: &str,
    more: &str,
) -> Option<(String, usize)> {
    let (num, num_trail, mut taken) = match joined {
        Some(num) => (num, trail, 1),
        None => {
            let next = words.get(i + 1)?;
            if aula_engine::has_inline_form(next) {
                return None;
            }
            let (nlead, ncore, ntrail) = marks(next);
            if !nlead.is_empty() || !is_localized_number(ncore) {
                return None;
            }
            (ncore, ntrail, 2)
        }
    };
    let mut said = format!("{lead}{num}");
    let mut trail = num_trail;
    if let Some(scale_token) = words.get(i + taken) {
        let (_, score, strail) = marks(scale_token);
        if ES_SCALES.contains(&score) && !aula_engine::has_inline_form(scale_token) {
            said.push(' ');
            said.push_str(score);
            said.push_str(" de ");
            said.push_str(more);
            trail = strail;
            taken += 1;
            said.push_str(trail);
            return Some((said, taken));
        }
    }
    if is_one_localized(num) {
        said.push(' ');
        said.push_str(one);
    } else {
        said.push(' ');
        said.push_str(more);
    }
    said.push_str(trail);
    Some((said, taken))
}

/// The text of an `es-419` root with the Spanish rules of this lexicon said as words: a unit after a
/// number, a symbol alone, a file name, an extension, a power, an amount and a percent. A word
/// with misaki's inline form already (a `pronounce` word) stays as it is, as in [`apply`]. A
/// changed text has one space between its words, as [`apply`] gives. `$` alone is "pesos" and
/// `US$` alone is "dólares" ([`ES_SYMBOLS`]); with a number they are amounts.
pub(crate) fn apply_es(text: &str) -> String {
    let words: Vec<&str> = aula_engine::words(text);
    let mut said: Vec<String> = Vec::with_capacity(words.len());
    let mut i = 0;
    while i < words.len() {
        let t = words[i];
        if aula_engine::has_inline_form(t) {
            said.push(t.to_string());
            i += 1;
            continue;
        }
        let (lead, core, trail) = marks(t);
        // `US$` or `$` before its amount (`US$ 20`, `$ 3,5 millones`, `$20`): the amount and the
        // currency, with the scale word before "de" (`3,5 millones de pesos`). The signs alone
        // go to [`say_es`], which says them as the currency words.
        let joined_dollars = core.strip_prefix("US$").filter(|r| is_localized_number(r));
        let joined_pesos = core.strip_prefix('$').filter(|r| is_localized_number(r));
        let amount = if core == "US$" || joined_dollars.is_some() {
            amount_es(&words, i, lead, trail, joined_dollars, "dólar", "dólares")
        } else if core == "$" || joined_pesos.is_some() {
            amount_es(&words, i, lead, trail, joined_pesos, "peso", "pesos")
        } else {
            None
        };
        match amount {
            Some((amount, taken)) => {
                said.push(amount);
                i += taken;
                continue;
            }
            None => said.push(say_es(t, i.checked_sub(1).map(|j| words[j]))),
        }
        i += 1;
    }
    if said.iter().map(|s| s.as_str()).eq(words.iter().copied()) {
        return text.to_string();
    }
    said.join(" ")
}

/// The text that a voice that reads text speaks for each word of an `es-419` cue: the Spanish rules
/// of [`say_es`], as [`plain`] is for English. An amount sign that [`say_es`] reads alone is the
/// currency word alone; the plain text of a word has no number after it to make an amount of it.
pub(crate) fn plain_es(words: &[String]) -> Vec<String> {
    let mut before: Option<&str> = None;
    words
        .iter()
        .map(|w| {
            let tokens: Vec<&str> = w.split_whitespace().collect();
            let said: Vec<String> = tokens
                .iter()
                .enumerate()
                .map(|(k, t)| {
                    let prev = if k == 0 { before } else { Some(tokens[k - 1]) };
                    if aula_engine::has_inline_form(t) {
                        written_words(t)
                    } else {
                        written_words(&say_es(t, prev))
                    }
                })
                .collect();
            before = tokens.last().copied().or(before);
            said.join(" ")
        })
        .collect()
}

#[cfg(test)]
mod es_tests {
    use super::{apply_es, plain_es};

    fn of(words: &[&str]) -> Vec<String> {
        plain_es(&words.iter().map(|w| w.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn a_unit_after_a_number_is_said_as_words_with_the_singular_after_one() {
        assert_eq!(apply_es("en 50 ms y 8 GB"), "en 50 milisegundos y 8 gigabytes");
        assert_eq!(apply_es("en 1 ms"), "en 1 milisegundo");
        assert_eq!(apply_es("a 25°C por la mañana"), "a 25 grados Celsius por la mañana");
        assert_eq!(apply_es("en 1 °C"), "en 1 grado Celsius");
        assert_eq!(apply_es("en 3 s"), "en 3 segundos");
        assert_eq!(apply_es("en 1 s"), "en 1 segundo");
        assert_eq!(apply_es("a 10 km/h"), "a 10 kilómetros por hora");
        assert_eq!(apply_es("a 1 km/h"), "a 1 kilómetro por hora");
        assert_eq!(apply_es("en 50ms"), "en 50 milisegundos");
        assert_eq!(apply_es("en 8GB"), "en 8 gigabytes");
        assert_eq!(apply_es("en 10km/h"), "en 10 kilómetros por hora");
        // A unit alone: `ms` as a word, but `s` alone stays (another word).
        assert_eq!(of(&["en", "ms"]), ["en", "milisegundos"]);
        assert_eq!(of(&["el", "s"]), ["el", "s"]);
    }

    #[test]
    fn a_symbol_alone_is_said_as_words() {
        assert_eq!(apply_es("a => b"), "a flecha b");
        assert_eq!(apply_es("a -> b"), "a flecha b");
        assert_eq!(apply_es("a != b"), "a distinto de b");
        assert_eq!(apply_es("a < b"), "a menor que b");
        assert_eq!(apply_es("a > b"), "a mayor que b");
        assert_eq!(apply_es("el # numeral"), "el numeral numeral");
        assert_eq!(apply_es("∑ de todo"), "suma de todo");
        assert_eq!(apply_es("x ∈ A"), "x pertenece a A");
        // A symbol in a word does not change.
        assert_eq!(apply_es("a<b"), "a<b");
    }

    #[test]
    fn a_file_name_and_an_extension_are_said_with_punto() {
        assert_eq!(apply_es("el package.json aquí"), "el package punto json aquí");
        assert_eq!(apply_es("el archivo .ts"), "el archivo punto ts");
        assert_eq!(apply_es("el Node.js corre"), "el Node punto js corre");
        assert_eq!(apply_es("el archive.tar.gz"), "el archive punto tar punto gz");
        // A number with a dot is not a file name.
        assert_eq!(apply_es("en 2024."), "en 2024.");
        assert_eq!(apply_es("el valor 1.024"), "el valor 1.024");
    }

    #[test]
    fn a_power_is_said_as_words() {
        assert_eq!(apply_es("el x² aquí"), "el x al cuadrado aquí");
        assert_eq!(apply_es("el 10⁻³ aquí"), "el 10 elevado a menos 3 aquí");
        assert_eq!(apply_es("el x³"), "el x al cubo");
        assert_eq!(apply_es("el x⁴"), "el x elevado a 4");
    }

    #[test]
    fn an_amount_is_said_as_words() {
        assert_eq!(apply_es("cuesta US$ 20"), "cuesta 20 dólares");
        assert_eq!(apply_es("cuesta US$ 1"), "cuesta 1 dólar");
        assert_eq!(apply_es("cuesta US$20"), "cuesta 20 dólares");
        assert_eq!(apply_es("cuesta $ 20"), "cuesta 20 pesos");
        assert_eq!(apply_es("cuesta $ 1"), "cuesta 1 peso");
        assert_eq!(apply_es("cuesta $3,5 millones"), "cuesta 3,5 millones de pesos");
        assert_eq!(apply_es("cuesta $ 3,5 millones."), "cuesta 3,5 millones de pesos.");
        assert_eq!(apply_es("cuesta US$ 1 millón"), "cuesta 1 millón de dólares");
        assert_eq!(apply_es("cuesta $20"), "cuesta 20 pesos");
        // The sign alone is the currency word.
        assert_eq!(apply_es("en $ y US$"), "en pesos y dólares");
    }

    #[test]
    fn a_percent_is_said_as_words() {
        assert_eq!(apply_es("en 12%"), "en 12 por ciento");
        assert_eq!(apply_es("en 12 %"), "en 12 por ciento");
        assert_eq!(apply_es("en 1 %"), "en 1 por ciento");
    }

    #[test]
    fn the_english_rules_do_not_run_for_es() {
        // No fraction, time, ISO date or "point oh": eSpeak NG reads the numbers itself.
        for text in ["a 3/4", "a las 9:30am", "en 2026-12-02", "viene 2.0"] {
            assert_eq!(apply_es(text), text, "{text}");
        }
        // `1.024` (thousands) and `3,5` (decimal) stay as written for eSpeak NG.
        assert_eq!(apply_es("son 1.024 archivos"), "son 1.024 archivos");
        assert_eq!(apply_es("son 3,5 litros"), "son 3,5 litros");
    }

    #[test]
    fn an_inline_form_stays_as_it_is() {
        assert_eq!(apply_es("el [Docker](/dˈɔkeʁ/) aquí"), "el [Docker](/dˈɔkeʁ/) aquí");
    }
}

#[cfg(test)]
mod pt_tests {
    use super::{apply_pt, plain_pt};

    fn of(words: &[&str]) -> Vec<String> {
        plain_pt(&words.iter().map(|w| w.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn a_unit_after_a_number_is_said_as_words_with_the_singular_after_one() {
        assert_eq!(apply_pt("em 50 ms e 8 GB"), "em 50 milissegundos e 8 gigabytes");
        assert_eq!(apply_pt("em 1 ms"), "em 1 milissegundo");
        assert_eq!(apply_pt("a 25°C de manhã"), "a 25 graus Celsius de manhã");
        assert_eq!(apply_pt("em 1 °C"), "em 1 grau Celsius");
        assert_eq!(apply_pt("em 3 s"), "em 3 segundos");
        assert_eq!(apply_pt("em 1 s"), "em 1 segundo");
        assert_eq!(apply_pt("a 10 km/h"), "a 10 quilômetros por hora");
        assert_eq!(apply_pt("a 1 km/h"), "a 1 quilômetro por hora");
        assert_eq!(apply_pt("em 50ms"), "em 50 milissegundos");
        assert_eq!(apply_pt("em 8GB"), "em 8 gigabytes");
        // A unit alone: `ms` as a word, but `s` alone stays (another word).
        assert_eq!(of(&["em", "ms"]), ["em", "milissegundos"]);
        assert_eq!(of(&["o", "s"]), ["o", "s"]);
    }

    #[test]
    fn a_symbol_alone_is_said_as_words() {
        assert_eq!(apply_pt("a => b"), "a seta b");
        assert_eq!(apply_pt("a -> b"), "a seta b");
        assert_eq!(apply_pt("a != b"), "a diferente de b");
        assert_eq!(apply_pt("a < b"), "a menor que b");
        assert_eq!(apply_pt("a > b"), "a maior que b");
        assert_eq!(apply_pt("o # cerquilha"), "o cerquilha cerquilha");
        assert_eq!(apply_pt("∑ de tudo"), "soma de tudo");
        assert_eq!(apply_pt("x ∈ A"), "x pertence a A");
        // A symbol in a word does not change.
        assert_eq!(apply_pt("a<b"), "a<b");
    }

    #[test]
    fn a_file_name_and_an_extension_are_said_with_ponto() {
        assert_eq!(apply_pt("o package.json aqui"), "o package ponto json aqui");
        assert_eq!(apply_pt("o arquivo .ts"), "o arquivo ponto ts");
        assert_eq!(apply_pt("o Node.js roda"), "o Node ponto js roda");
        assert_eq!(apply_pt("o archive.tar.gz"), "o archive ponto tar ponto gz");
        // A number with a dot is not a file name.
        assert_eq!(apply_pt("em 2024."), "em 2024.");
        assert_eq!(apply_pt("o valor 1.024"), "o valor 1.024");
    }

    #[test]
    fn a_power_is_said_as_words() {
        assert_eq!(apply_pt("o x² aqui"), "o x ao quadrado aqui");
        assert_eq!(apply_pt("o 10⁻³ aqui"), "o 10 elevado a menos 3 aqui");
        assert_eq!(apply_pt("o x³"), "o x ao cubo");
        assert_eq!(apply_pt("o x⁴"), "o x elevado a 4");
    }

    #[test]
    fn an_amount_in_reais_is_said_as_words() {
        assert_eq!(apply_pt("custa R$ 20"), "custa 20 reais");
        assert_eq!(apply_pt("custa R$ 1"), "custa 1 real");
        assert_eq!(apply_pt("custa R$3,5 milhões"), "custa 3,5 milhões de reais");
        assert_eq!(apply_pt("custa R$ 3,5 milhões."), "custa 3,5 milhões de reais.");
        assert_eq!(apply_pt("custa R$ 1 milhão"), "custa 1 milhão de reais");
        assert_eq!(apply_pt("custa R$20"), "custa 20 reais");
    }

    #[test]
    fn a_percent_is_said_as_words() {
        assert_eq!(apply_pt("em 12%"), "em 12 por cento");
        assert_eq!(apply_pt("em 12 %"), "em 12 por cento");
        assert_eq!(apply_pt("em 1 %"), "em 1 por cento");
    }

    #[test]
    fn the_english_rules_do_not_run_for_pt() {
        // No fraction, time, ISO date or "point oh": eSpeak NG reads the numbers itself.
        for text in ["a 3/4", "às 9:30am", "em 2026-12-02", "vem 2.0"] {
            assert_eq!(apply_pt(text), text, "{text}");
        }
        // `1.024` (thousands) and `3,5` (decimal) stay as written for eSpeak NG.
        assert_eq!(apply_pt("são 1.024 arquivos"), "são 1.024 arquivos");
        assert_eq!(apply_pt("são 3,5 litros"), "são 3,5 litros");
    }

    #[test]
    fn an_inline_form_stays_as_it_is() {
        assert_eq!(apply_pt("o [Docker](/dˈɔkeʁ/) aqui"), "o [Docker](/dˈɔkeʁ/) aqui");
    }
}

/// The middle of a token: the token with no marks around it and no possessive `'s`.
pub(crate) fn middle(t: &str) -> &str {
    let core = marks(t).1;
    let s = core.char_indices().rev().nth(1).map_or(core.len(), |(i, _)| i);
    if possessive_at(&core[s..]).is_empty() { core } else { &core[..s] }
}

/// The words of the reading of token `t`, when the context decides its reading and this lexicon
/// gives it one reading (issue #495). `before` is the token before it, if any. `aula check`
/// gives a note for each such word. The list is short on purpose: each one has two readings
/// that a lesson can use.
///
/// - `sin` and `cos`: the maths functions ("sine", "koz"), or the English word "sin" and
///   "cosine".
/// - `GB` alone: "gigabytes", or Great Britain. After a number it is the unit.
/// - `*` alone: "times", or a star, a pointer or a wildcard.
/// - A time with no "am" or "pm" (`3:00`, `14:30`): a time of the day, or a length of time (3
///   minutes) or a ratio.
pub(crate) fn ambiguous(t: &str, before: Option<&str>) -> Option<String> {
    if t == "*" {
        return symbol(t).map(str::to_string);
    }
    let core = middle(t);
    match core.to_ascii_lowercase().as_str() {
        "sin" => return Some("sine".to_string()),
        "cos" => return Some("koz".to_string()),
        _ => {}
    }
    let after_number = before.map(marks).is_some_and(|(_, n, end)| end.is_empty() && is_number(n));
    if core == "GB" && !after_number {
        return unit_alone(core);
    }
    core.ends_with(|c: char| c.is_ascii_digit()).then(|| time(core)).flatten()
}

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{LexiconEntry, SayPart, WordReading};

/// The project lexicon (`theme.narration.lexicon`, issue #483): each written word of the
/// project and its reading (#1132): the phonemes for `aula` (its phonemes, else its `say`) and
/// the words of its `say`. The narrator speaks a word of it as a `pronounce` word: the
/// chapter splits each `say` at its words ([`Project::split`]), so the written word keeps its
/// word time. It comes before the tables of this file, which do not read a word in misaki's
/// inline form.
///
/// The match is the match of [`token`]: the whole word, after opening marks and before
/// closing marks, with or without a possessive `'s`. The case must be the same, but a key that
/// starts with a lowercase letter also matches the word with a capital first letter (the start
/// of a sentence).
#[derive(Clone, Debug, Default)]
pub(crate) struct Project {
    /// Each key, the phonemes for `aula` (its phonemes, else its `say`), and the words of its `say` (none
    /// for a provider with no reading).
    words: Vec<(String, Option<String>, Option<String>)>,
}

/// The reading of a word of the project lexicon for each provider: the phonemes for `aula` (its phonemes, else its `say`) and the
/// words of its `say`, each none when that provider has no reading.
type Found = (Option<String>, Option<String>);

/// True when `key` can be a key of the project lexicon: one word with no space, no square
/// bracket, and no mark at its start or end that the match takes away.
pub(crate) fn is_project_key(key: &str) -> bool {
    !key.contains(|c: char| c.is_whitespace() || c == '[' || c == ']')
        && key.chars().any(char::is_alphanumeric)
        && marks(key) == ("", key, "")
}

/// `word` with a capital first letter.
fn capital(word: &str) -> String {
    let mut chars = word.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

impl Project {
    /// The lexicon of `words` (a key and its phonemes). A later key replaces an earlier one, as
    /// in a JavaScript object.
    #[cfg(test)]
    pub(crate) fn new(words: Vec<(String, String)>) -> Project {
        Project::with_said(words.into_iter().map(|(w, p)| (w, Some(p), None)).collect())
    }

    /// The lexicon of `words` (a key, the phonemes for `aula` (its phonemes, else its `say`), and the words of its
    /// `phonon` reading).
    pub(crate) fn with_said(words: Vec<(String, Option<String>, Option<String>)>) -> Project {
        Project { words: words.into_iter().rev().collect() }
    }

    /// The readings of `word`: its key, or the key in lower case of a word with a capital first
    /// letter.
    fn find(&self, word: &str) -> Option<(Option<&str>, Option<&str>)> {
        let same = self.words.iter().find(|(w, _, _)| w == word);
        let capitalised = || {
            self.words
                .iter()
                .find(|(w, _, _)| w.starts_with(|c: char| c.is_lowercase()) && capital(w) == word)
        };
        same.or_else(capitalised).map(|(_, p, said)| (p.as_deref(), said.as_deref()))
    }

    /// The readings of the middle of a token (the token with no marks): a word of the lexicon,
    /// or a word of the lexicon with its possessive `'s` (in its phonemes and its words).
    fn readings(&self, core: &str) -> Option<Found> {
        if let Some((p, said)) = self.find(core) {
            return Some((p.map(str::to_string), said.map(str::to_string)));
        }
        let s = core.char_indices().rev().nth(1).map(|(i, _)| i)?;
        let stem = &core[..s];
        let (p, said) =
            self.find(stem).filter(|_| possessive_at(&core[s..]).len() == core.len() - s)?;
        Some((
            p.map(|p| format!("{p}{}", possessive(p))),
            said.map(|w| format!("{w}{}", &core[s..])),
        ))
    }

    /// The parts of `text`: plain text (none), and each word of the lexicon with its readings.
    /// The parts in order are `text`. A word in misaki's inline form (a `pronounce` word) stays
    /// in the plain text.
    pub(crate) fn split(&self, text: &str) -> Vec<(String, Option<Found>)> {
        let mut out: Vec<(String, Option<Found>)> = Vec::new();
        let mut plain = String::new();
        let mut at = 0;
        for t in aula_engine::words(text) {
            // `words` gives slices of `text`: the start of each is its byte offset.
            let start = t.as_ptr() as usize - text.as_ptr() as usize;
            plain.push_str(&text[at..start]);
            at = start + t.len();
            let (lead, core, trail) = marks(t);
            let found = (!core.is_empty() && !aula_engine::has_inline_form(t))
                .then(|| self.readings(core))
                .flatten();
            match found {
                Some(p) => {
                    plain.push_str(lead);
                    if !plain.is_empty() {
                        out.push((std::mem::take(&mut plain), None));
                    }
                    out.push((core.to_string(), Some(p)));
                    plain.push_str(trail);
                }
                None => plain.push_str(t),
            }
        }
        plain.push_str(&text[at..]);
        if !plain.is_empty() || out.is_empty() {
            out.push((plain, None));
        }
        out
    }

    /// `text` with each word of the lexicon that has a reading for `aula` in misaki's inline form
    /// `[word](/phonemes/)`.
    pub(crate) fn apply(&self, text: &str) -> String {
        self.split(text)
            .into_iter()
            .map(|(t, p)| match p {
                Some((Some(p), _)) => format!("[{t}](/{p}/)"),
                _ => t,
            })
            .collect()
    }
}

/// How the voices of `aula` read a word: words, which the front end of the narrator reads, or
/// phonemes of Kokoro's token table.
enum Pronunciation {
    Words(String),
    Phonemes(String),
}

/// The reading of the voices of `aula` of `reading`: its phonemes, else its `say` (#1132).
fn aula_reading(phonemes: Option<String>, say: Option<&str>) -> Option<Pronunciation> {
    match phonemes {
        Some(p) => Some(Pronunciation::Phonemes(p)),
        None => say.map(|w| Pronunciation::Words(w.to_string())),
    }
}

/// The front end of a narration language: the G2P that reads its words. The language set now
/// (`text::front_end`) gives it for the project rules; each `phonemize-*` entry gives its own.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum FrontEnd {
    British,
    Portuguese,
    Spanish,
}

/// The phonemes of a reading: phonemes as they are, or words with the front end of the
/// narrator of its language (this lexicon of the language, then its G2P). Of words, only the
/// symbols of Kokoro's token table stay, as the narrator keeps only those. Phonemes given as
/// they are stay as they are, so the caller can name a symbol that is not in the token table
/// (`pronounce-symbols` of a `say`, `lexicon-symbols` of the lexicon) instead of dropping it.
fn reading_phonemes(reading: Pronunciation, front_end: FrontEnd) -> Result<String, Diagnostic> {
    Ok(match reading {
        Pronunciation::Phonemes(p) => p,
        Pronunciation::Words(words) => {
            let said = match front_end {
                FrontEnd::Portuguese => crate::text::phonemize_pt_text(&words),
                FrontEnd::Spanish => crate::text::phonemize_es_text(&words),
                FrontEnd::British => crate::text::phonemize(&apply(&words))?,
            };
            said.chars()
                .filter(|c| aula_engine::PHONEMES.contains(*c))
                .collect::<String>()
                .trim()
                .to_string()
        }
    })
}

/// The engine parts of the parts of a `say` (a `say` item, the title or a heading). The reading of the
/// voices of `aula` (the phonemes, else the `say` in words) becomes phonemes here, with the
/// front end of the narrator ([`reading_phonemes`]). So the spoken text has one inline form for
/// the written word, and the word times keep the written word as one word. The `say` is the
/// words of a voice that reads text. Plain text is split at the words of the project lexicon:
/// each is a `pronounce` word. A reading that the front end cannot read is the error.
pub(crate) fn say_parts(
    parts: Vec<SayPart>,
    lexicon: &Project,
) -> Result<Vec<aula_engine::SayPart>, Diagnostic> {
    let mut out = Vec::new();
    for part in parts {
        let Some(reading) = part.reading else {
            out.extend(lexicon.split(&part.text).into_iter().map(
                |(text, reading)| match reading {
                    Some((phonemes, said)) => {
                        aula_engine::SayPart::Pronounce { written: text, phonemes, said }
                    }
                    None => aula_engine::SayPart::Text(text),
                },
            ));
            continue;
        };
        let WordReading { say, phonemes } = reading;
        let phonemes = aula_reading(phonemes, say.as_deref())
            .map(|r| reading_phonemes(r, crate::text::front_end()))
            .transpose()?;
        let said = say.map(|w| w.trim().to_string());
        out.push(aula_engine::SayPart::Pronounce { written: part.text, phonemes, said });
    }
    Ok(out)
}

/// The project lexicon of `entries` and the problems of its entries, each a code, a message and
/// a hint. A reading with a problem is left out of the lexicon.
pub(crate) fn project(entries: Vec<LexiconEntry>) -> (Project, Vec<(String, String, String)>) {
    project_language(entries, crate::text::front_end())
}

/// [`project`] with its `say` readings phonemized with the Portuguese front end: the
/// `phonemize-pt-br` entry, whose language is its own and does not read the language set now.
pub(crate) fn project_pt(entries: Vec<LexiconEntry>) -> (Project, Vec<(String, String, String)>) {
    project_language(entries, FrontEnd::Portuguese)
}

/// [`project`] with its `say` readings phonemized with the Spanish front end: the
/// `phonemize-es` entry, whose language is its own and does not read the language set now.
pub(crate) fn project_es(entries: Vec<LexiconEntry>) -> (Project, Vec<(String, String, String)>) {
    project_language(entries, FrontEnd::Spanish)
}

fn project_language(
    entries: Vec<LexiconEntry>,
    front_end: FrontEnd,
) -> (Project, Vec<(String, String, String)>) {
    let mut words = Vec::new();
    let mut problems = Vec::new();
    for LexiconEntry { word, reading: WordReading { say, phonemes } } in entries {
        if !is_project_key(&word) {
            problems.push((
                "lexicon-key".into(),
                format!("lexicon: the key {word:?} is not one word"),
                "write one word with no space, no square bracket and no mark at its start or end: the match finds the marks around the word and a possessive `'s`".into(),
            ));
            continue;
        }
        let said = match say.map(|w| w.trim().to_string()) {
            Some(w) if w.is_empty() => {
                problems.push((
                    "lexicon-empty-reading".into(),
                    format!("lexicon: the say of {word:?} is empty"),
                    "give the words that the narrator says, as { say: \"…\" }".into(),
                ));
                None
            }
            said => said,
        };
        let phonemes = match aula_reading(phonemes, said.as_deref())
            .map(|reading| aula_phonemes(&word, reading, front_end))
        {
            Some(Ok(p)) => Some(p),
            Some(Err(problem)) => {
                problems.push(problem);
                None
            }
            None => None,
        };
        if phonemes.is_some() || said.is_some() {
            words.push((word, phonemes, said));
        }
    }
    (Project::with_said(words), problems)
}

/// The phonemes of the reading of the voices of `aula` of the lexicon key `word`, or its
/// problem: a code, a message and a hint.
fn aula_phonemes(
    word: &str,
    reading: Pronunciation,
    front_end: FrontEnd,
) -> Result<String, (String, String, String)> {
    if let Pronunciation::Phonemes(p) = &reading {
        let unknown: String = p.chars().filter(|c| !aula_engine::PHONEMES.contains(*c)).collect();
        if !unknown.is_empty() {
            return Err((
                "lexicon-symbols".into(),
                format!(
                    "lexicon: the aula phonemes of {word:?} have symbols that are not in Kokoro's token table: {unknown:?}"
                ),
                "write the phonemes with misaki's symbols (`A` = eɪ, `I` = aɪ, `Q` = əʊ, `W` = aʊ, `Y` = ɔɪ), as `aula tokens` shows them, or give only a say: { say: \"…\" }".into(),
            ));
        }
    }
    match reading_phonemes(reading, front_end) {
        Ok(p) if !p.trim().is_empty() => Ok(p.trim().to_string()),
        Ok(_) => Err((
            "lexicon-no-phonemes".into(),
            format!("lexicon: the reading of {word:?} has no phonemes"),
            "give the phonemes, or the words, that the narrator must say".into(),
        )),
        Err(e) => Err((
            e.code.unwrap_or_else(|| "lexicon-reading".to_string()),
            format!("lexicon: the reading of {word:?}: {}", e.message),
            String::new(),
        )),
    }
}

#[cfg(test)]
mod plain_tests {
    use super::plain;

    fn of(words: &[&str]) -> Vec<String> {
        plain(&words.iter().map(|w| w.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn a_rule_says_its_words_and_a_table_word_stays_written() {
        assert_eq!(
            of(&["It", "takes", "50", "ms,", "see", "package.json.", "The", "config", "->", "x."]),
            [
                "It",
                "takes",
                "50",
                "milliseconds,",
                "see",
                "package dot json.",
                "The",
                "config",
                "arrow",
                "x."
            ]
        );
    }

    #[test]
    fn a_say_reading_is_said_as_its_words() {
        assert_eq!(of(&["The", "Gee Bee", "drive."]), ["The", "Gee Bee", "drive."]);
    }
}

#[cfg(test)]
mod project_tests {
    use super::{Project, is_project_key};

    fn project() -> Project {
        Project::new(vec![
            ("aula".into(), "ˈWlə".into()),
            ("Mobject".into(), "ˈɛm ˈɒbʤɪkt".into()),
            ("GB".into(), "ɡɹˈAt bɹˈɪtᵊn".into()),
            ("Node.js".into(), "nˈQd ʤˈAɛs".into()),
        ])
    }

    #[test]
    fn a_word_of_the_project_becomes_the_inline_form() {
        let p = project();
        assert_eq!(p.apply("I like aula."), "I like [aula](/ˈWlə/).");
        assert_eq!(p.apply("the Mobject class"), "the [Mobject](/ˈɛm ˈɒbʤɪkt/) class");
        assert_eq!(p.apply("in GB, then"), "in [GB](/ɡɹˈAt bɹˈɪtᵊn/), then");
        assert_eq!(p.apply("Node.js."), "[Node.js](/nˈQd ʤˈAɛs/).");
        // The spaces of the text stay as they are.
        assert_eq!(p.apply("a\n  aula  b "), "a\n  [aula](/ˈWlə/)  b ");
        assert_eq!(p.apply(""), "");
        // A `pronounce` word stays as it is, also with spaces in its phonemes.
        assert_eq!(p.apply("[aula](/a b/) aula"), "[aula](/a b/) [aula](/ˈWlə/)");
    }

    #[test]
    fn the_match_has_marks_around_the_word_and_a_possessive() {
        let p = project();
        assert_eq!(p.apply("(aula)"), "([aula](/ˈWlə/))");
        assert_eq!(p.apply("“aula”,"), "“[aula](/ˈWlə/)”,");
        assert_eq!(p.apply("aula's engine"), "[aula's](/ˈWləz/) engine");
        assert_eq!(p.apply("aula’s"), "[aula’s](/ˈWləz/)");
        assert_eq!(p.apply("Mobject's"), "[Mobject's](/ˈɛm ˈɒbʤɪkts/)");
        // Only the whole word.
        for text in ["aulas", "x(aula", "aula-based", "a/aula", "aula'll", "Mobjects"] {
            assert_eq!(p.apply(text), text);
        }
    }

    #[test]
    fn the_case_is_the_same_or_a_capital_first_letter_of_a_lowercase_key() {
        let p = project();
        assert_eq!(p.apply("Aula is"), "[Aula](/ˈWlə/) is");
        for text in ["AULA", "aUla", "mobject", "MOBJECT", "gb", "Gb"] {
            assert_eq!(p.apply(text), text);
        }
        // A key with the capital letter comes before the lowercase key.
        let both = Project::new(vec![("aula".into(), "a".into()), ("Aula".into(), "b".into())]);
        assert_eq!(both.apply("aula Aula"), "[aula](/a/) [Aula](/b/)");
    }

    #[test]
    fn a_later_key_replaces_an_earlier_one() {
        let p = Project::new(vec![("aula".into(), "a".into()), ("aula".into(), "b".into())]);
        assert_eq!(p.apply("aula"), "[aula](/b/)");
    }

    #[test]
    fn the_parts_in_order_are_the_text() {
        let p = project();
        assert_eq!(
            p.split("So (aula's) GB."),
            vec![
                ("So (".to_string(), None),
                ("aula's".to_string(), Some((Some("ˈWləz".to_string()), None))),
                (") ".to_string(), None),
                ("GB".to_string(), Some((Some("ɡɹˈAt bɹˈɪtᵊn".to_string()), None))),
                (".".to_string(), None),
            ]
        );
        assert_eq!(p.split("no words"), vec![("no words".to_string(), None)]);
        assert_eq!(p.split(""), vec![(String::new(), None)]);
    }

    #[test]
    fn an_entry_with_a_problem_is_left_out() {
        use super::project;
        use crate::bindings::exports::aula::engine::engine::{LexiconEntry, WordReading};
        let entry = |w: &str, say: Option<&str>, phonemes: Option<&str>| LexiconEntry {
            word: w.into(),
            reading: WordReading { say: say.map(Into::into), phonemes: phonemes.map(Into::into) },
        };
        let (lexicon, problems) = project(vec![
            entry("aula", None, Some("ˈWlə")),
            entry("two words", None, Some("tˈuː")),
            entry("GB", Some(" "), None),
            entry("Mobject", Some("M object"), Some("ɛm/x")),
            entry("x", None, Some(" ")),
            entry("Felix", Some(" "), Some("fˈilɪks")),
        ]);
        // A say with a problem is left out, and so are phonemes with a problem: "Mobject" keeps
        // its say, and "Felix" its phonemes.
        assert_eq!(
            lexicon.apply("aula GB Mobject x Felix"),
            "[aula](/ˈWlə/) GB Mobject x [Felix](/fˈilɪks/)"
        );
        assert_eq!(
            lexicon.split("Mobject"),
            vec![("Mobject".to_string(), Some((None, Some("M object".to_string()))))]
        );
        let messages: Vec<&str> = problems.iter().map(|(_, m, _)| m.as_str()).collect();
        assert_eq!(
            messages,
            [
                r#"lexicon: the key "two words" is not one word"#,
                r#"lexicon: the say of "GB" is empty"#,
                r#"lexicon: the aula phonemes of "Mobject" have symbols that are not in Kokoro's token table: "/""#,
                r#"lexicon: the reading of "x" has no phonemes"#,
                r#"lexicon: the say of "Felix" is empty"#,
            ]
        );
    }

    #[test]
    fn each_provider_has_its_own_reading() {
        let p = Project::with_said(vec![
            ("Felix".into(), Some("fˈilɪks".into()), Some("fee-lix".into())),
            ("GB".into(), None, Some("gigabytes".into())),
        ]);
        // Only the reading for `aula` is in the inline form: a word with no reading for `aula` stays as
        // written, and misaki reads it in its context.
        assert_eq!(p.apply("Felix's GB."), "[Felix's](/fˈilɪksɪz/) GB.");
        assert_eq!(
            p.split("Felix's GB."),
            vec![
                (
                    "Felix's".to_string(),
                    Some((Some("fˈilɪksɪz".to_string()), Some("fee-lix's".to_string())))
                ),
                (" ".to_string(), None),
                ("GB".to_string(), Some((None, Some("gigabytes".to_string())))),
                (".".to_string(), None),
            ]
        );
    }

    #[test]
    fn phonemes_given_as_they_are_stay_as_they_are() {
        use super::{FrontEnd, Pronunciation, reading_phonemes};
        // A symbol that is not in Kokoro's token table stays in the phonemes, so the caller
        // names it (`pronounce-symbols`): filtering it here would drop the error.
        for front_end in [FrontEnd::British, FrontEnd::Portuguese, FrontEnd::Spanish] {
            assert_eq!(
                reading_phonemes(Pronunciation::Phonemes("ɡ/b".into()), front_end).unwrap(),
                "ɡ/b"
            );
            assert_eq!(
                reading_phonemes(Pronunciation::Phonemes("gigabytes/".into()), front_end).unwrap(),
                "gigabytes/"
            );
        }
    }

    #[test]
    fn a_key_is_one_word() {
        for key in ["aula", "Mobject", "GB", "Node.js", "addUpdater", "f(x)", "C++", "x²"] {
            assert!(is_project_key(key), "{key}");
        }
        for key in ["", " ", "two words", "a\tb", "[aula]", "(aula)", "aula.", "\"aula\"", "--"] {
            assert!(!is_project_key(key), "{key}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{CASED, SYMBOLS, UNITS, WORDS, ambiguous, apply, middle};

    #[test]
    fn an_inline_form_of_the_text_stays_as_it_is() {
        // A `pronounce` word of a say: the lexicon does not read it, also with spaces in it.
        assert_eq!(
            apply("the [Mobject](/ˈɛm ˈɒbʤɪkt/) class"),
            "the [Mobject](/ˈɛm ˈɒbʤɪkt/) class"
        );
        assert_eq!(
            apply("4 [GB](/ɡˈɪɡə bˌIts/), in  JSON [1]."),
            "4 [GB](/ɡˈɪɡə bˌIts/), in [JSON](/ʤˈAsᵊn/) (1)."
        );
    }

    #[test]
    fn an_ambiguous_word_has_the_words_of_its_reading() {
        let reading = |t, before| ambiguous(t, before).unwrap_or_default();
        assert_eq!(reading("sin", None), "sine");
        assert_eq!(reading("(Sin),", None), "sine");
        assert_eq!(reading("cos", Some("the")), "koz");
        assert_eq!(reading("GB", None), "gigabytes");
        assert_eq!(reading("GB's", Some("the")), "gigabytes");
        assert_eq!(reading("*", Some("a")), "times");
        assert_eq!(reading("3:00", None), "3 o'clock");
        assert_eq!(reading("14:30.", Some("at")), "14 30");
        // A unit after a number, a time with "am" or "pm", and words with one reading.
        for (t, before) in [
            ("GB", Some("4")),
            ("GB.", Some("(1.5")),
            ("9:30am", None),
            ("3:00pm", None),
            ("MB", None),
            ("gb", None),
            ("sine", None),
            ("sinh", None),
            ("a*b", None),
            ("24:99", None),
        ] {
            assert_eq!(ambiguous(t, before), None, "{t}");
        }
    }

    #[test]
    fn the_middle_of_a_token_has_no_marks_and_no_possessive() {
        for (t, m) in [("(Manim),", "Manim"), ("“Manim's”", "Manim"), ("Manim’s.", "Manim")] {
            assert_eq!(middle(t), m);
        }
        for t in ["Node.js", "f(x)", "s", "*"] {
            assert_eq!(middle(t), t);
        }
    }

    #[test]
    fn each_entry_becomes_the_inline_form_and_its_phonemes_are_in_the_token_table() {
        for (w, p) in WORDS.iter().chain(CASED) {
            assert_eq!(apply(w), format!("[{w}](/{p}/)"), "{w}");
            if w.is_ascii() && !CASED.iter().any(|(c, _)| c == w) {
                let upper = w.to_ascii_uppercase();
                assert_eq!(apply(&upper), format!("[{upper}](/{p}/)"), "{upper}");
            }
            let missing: Vec<char> =
                p.chars().filter(|c| *c != ' ' && !aula_engine::PHONEMES.contains(*c)).collect();
            assert!(missing.is_empty(), "{w}: {missing:?} is not in the token table");
        }
    }

    #[test]
    fn a_cased_entry_matches_only_its_case() {
        for text in ["Mr Smith", "a cap", "my nan", "the os module", "Ok, so", "BeRT"] {
            assert_eq!(apply(text), text);
        }
        assert_eq!(apply("OS"), "[OS](/ˌQˈɛs/)");
    }

    #[test]
    fn a_plural_of_capitals_has_the_phonemes_and_s() {
        assert_eq!(apply("IDEs"), "[IDEs](/ˌIdˌiːˈiːz/)");
        assert_eq!(apply("GUIDs"), "[GUIDs](/ɡˈuːɪdz/)");
        assert_eq!(apply("the ides"), "the ides");
    }

    #[test]
    fn a_symbol_alone_is_said_as_words() {
        for (s, words) in SYMBOLS {
            assert_eq!(apply(&format!("a {s} b")), format!("a {words} b"), "{s}");
        }
        assert_eq!(apply("(∑)."), "(sum).");
        assert_eq!(apply("χ²"), "chi squared");
        for text in ["a<b", "a->b", "#hashtag", "x*y", "C++ and F", "a – b", "a - b"] {
            assert_eq!(apply(text), text);
        }
    }

    #[test]
    fn a_unit_after_a_number_is_said_as_words() {
        for (text, expected) in [
            ("50 ms", "50 milliseconds"),
            ("1 s, then 2 s.", "1 second, then 2 seconds."),
            ("(34 MB)", "(34 megabytes)"),
            ("8GB", "8 gigabytes"),
            ("0.8s", "0.8 seconds"),
            ("1,500 px", "1,500 pixels"),
            ("25°C", "25 degrees Celsius"),
            ("1 °C", "1 degree Celsius"),
            ("10 %", "10 percent"),
            ("24kHz", "24 [kHz](/kˈɪlQhəːts/)"),
            ("60 Hz", "60 [Hz](/hˈɜːts/)"),
            ("3GHz", "3 GHz"),
            ("5 mm", "5 millimetres"),
            ("in ms", "in milliseconds"),
            ("the MB.", "the megabytes."),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
        for (symbol, one, more, _) in UNITS {
            assert_eq!(apply(&format!("1 {symbol}")), format!("1 {one}"), "{symbol}");
            assert_eq!(apply(&format!("2 {symbol}")), format!("2 {more}"), "{symbol}");
        }
        for text in ["the 1990s", "3s", "a s", "min(a, b)", "the %", "50ms2", "en-GB"] {
            assert_eq!(apply(text), text);
        }
    }

    #[test]
    fn maths_is_said_as_words() {
        for (text, expected) in [
            ("x²", "x squared"),
            ("x³", "x cubed"),
            ("10⁻³", "10 to the power of minus 3"),
            ("2ⁿ", "2 to the power of n"),
            ("x²+1", "x squared +1"),
            ("f(x)", "f of x"),
            ("f'(x)", "f prime of x"),
            ("f′′(x)", "f double prime of x"),
            ("(f(x))", "(f of x)"),
            ("O(n²).", "O of n squared."),
            ("n!", "n factorial"),
            ("1/2", "1 half"),
            ("3/4", "3 quarters"),
            ("2/3", "2 thirds"),
            // A leading zero marks a date or a code, not a fraction (issue #523).
            ("03/04", "zero three slash zero four"),
            ("01/12", "zero one slash one two"),
            ("3/04", "three slash zero four"),
            ("00/00", "zero zero slash zero zero"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
        for text in ["24/7", "12/02/2026", "3/3", "1/20", "²", "Hello!", "fn(a, b)", "ab(x)"] {
            assert_eq!(apply(text), text);
        }
    }

    #[test]
    fn times_dates_sizes_and_amounts_are_said_as_words() {
        for (text, expected) in [
            ("9:30", "9 30"),
            ("9:05", "9 oh 5"),
            ("10:00", "10 o'clock"),
            ("14:00", "14 hundred"),
            ("09:00", "9 hundred"),
            ("9:00am", "9 AM"),
            ("3:15pm.", "3 15 PM."),
            ("2026-12-02", "2 December 2026"),
            ("1920x1080", "1920 by 1080"),
            ("1280×720", "1280 by 720"),
            ("$1.5M", "1.5 million dollars"),
            ("$20k", "20 thousand dollars"),
            ("2.0", "2 point oh"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
        for text in ["localhost:3000", "16:9", "25:00", "2026-13-02", "0x1F", "3x", "$5", "1.0.0"] {
            assert_eq!(apply(text), text);
        }
    }

    #[test]
    fn an_extension_has_dot_before_it() {
        for (text, expected) in [
            (".ts", "dot ts"),
            (".json", "dot [json](/ʤˈAsᵊn/)"),
            (".tar.gz", "dot tar dot gz"),
            ("Open .gitignore.", "Open dot gitignore."),
            ("(.yml)", "(dot [yml](/jˈamᵊl/))"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
        for text in ["...", "It ends...", ".5", "a .", "./src"] {
            assert_eq!(apply(text), text);
        }
    }

    #[test]
    fn a_word_of_the_table_after_a_hyphen_is_a_word() {
        assert_eq!(apply("wasm-bindgen"), "[wasm](/wˈɒzəm/) [bindgen](/bˈInd ʤˈɛn/)");
        assert_eq!(apply("SPIR-V"), "[SPIR](/spˈɪə/)-V");
        assert_eq!(apply("a-yaml."), "a [yaml](/jˈamᵊl/).");
        assert_eq!(apply("well-known"), "well-known");
    }

    #[test]
    fn each_word_of_the_table_becomes_the_inline_form() {
        for (text, expected) in [
            ("rustc", "[rustc](/ɹˈʌst sˈiː/)"),
            ("kHz", "[kHz](/kˈɪlQhəːts/)"),
            ("onnx", "[onnx](/ˈɒnɪks/)"),
            ("ONNX", "[ONNX](/ˈɒnɪks/)"),
            ("JSON", "[JSON](/ʤˈAsᵊn/)"),
            ("json", "[json](/ʤˈAsᵊn/)"),
            ("WASM", "[WASM](/wˈɒzəm/)"),
            ("CUDA", "[CUDA](/kˈuːdə/)"),
            ("esbuild", "[esbuild](/ˌiːˌɛs bˈɪld/)"),
            ("Kokoro", "[Kokoro](/kˈQkəɹQ/)"),
            ("config", "[config](/kˈɒnfɪɡ/)"),
            ("Config.", "[Config](/kˈɒnfɪɡ/)."),
            ("configs", "[configs](/kˈɒnfɪɡz/)"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn only_whole_words_match() {
        assert_eq!(apply("jsonish wasmtime rustcode"), "jsonish wasmtime rustcode");
        assert_eq!(
            apply("The ONNX file, at 24 kHz."),
            "The [ONNX](/ˈɒnɪks/) file, at 24 [kHz](/kˈɪlQhəːts/)."
        );
        assert_eq!(apply("(WASM)"), "([WASM](/wˈɒzəm/))");
    }

    #[test]
    fn a_file_name_has_dot_between_its_parts() {
        for (text, expected) in [
            ("join.onnx", "join dot [onnx](/ˈɒnɪks/)"),
            ("size.lock", "size dot lock"),
            ("index.ts", "index dot ts"),
            ("package.json", "package dot [json](/ʤˈAsᵊn/)"),
            ("Node.js", "Node dot js"),
            ("Open package.json.", "Open package dot [json](/ʤˈAsᵊn/)."),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_possessive_is_inside_the_inline_form() {
        for (text, expected) in [
            ("Kokoro's voice", "[Kokoro's](/kˈQkəɹQz/) voice"),
            ("ONNX’s file", "[ONNX’s](/ˈɒnɪksɪz/) file"),
            ("the kHz's", "the [kHz's](/kˈɪlQhəːtsɪz/)"),
            ("package.json's keys", "package dot [json's](/ʤˈAsᵊnz/) keys"),
            ("Kokoro'sBBC", "Kokoro'sBBC"),
            ("Kokoro'll", "Kokoro'll"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_word_joined_to_another_word_stays() {
        for (text, expected) in [
            ("(ONNX)", "([ONNX](/ˈɒnɪks/))"),
            ("“ONNX”", "“[ONNX](/ˈɒnɪks/)”"),
            ("'ONNX'", "'[ONNX](/ˈɒnɪks/)'"),
            ("ONNX-based", "[ONNX](/ˈɒnɪks/)-based"),
            ("x(ONNX", "x(ONNX"),
            ("-ONNX", "-ONNX"),
            ("a/ONNX", "a/ONNX"),
            ("ONNX/WASM", "ONNX/WASM"),
            ("a/package.json", "a/package dot json"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_changed_text_has_one_space_between_words() {
        assert_eq!(apply("a\n\tKokoro  b\n"), "a [Kokoro](/kˈQkəɹQ/) b");
        assert_eq!(apply("a\n\tb  c\n"), "a\n\tb  c\n");
    }

    #[test]
    fn a_changed_text_has_round_brackets() {
        assert_eq!(apply("[a] ONNX"), "(a) [ONNX](/ˈɒnɪks/)");
        assert_eq!(apply("[a] b"), "[a] b");
    }

    #[test]
    fn other_text_does_not_change() {
        for text in [
            "It ends here.",
            "It ends here. Then it starts again...",
            "e.g. this, i.e. that, the U.S.",
            "$1.5 million, 3.5 seconds, v1.2",
            "SHA-256 and UTF-8.",
            "It's done!",
            "",
        ] {
            assert_eq!(apply(text), text);
        }
    }
}
