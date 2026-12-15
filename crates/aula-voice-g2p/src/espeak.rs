//! misaki's eSpeak NG fallback, `EspeakFallback(british=True)`, around an eSpeak NG that the
//! caller gives ([`Espeak`]: in aula, the eSpeak NG component of `espeak/`).
//!
//! misaki calls phonemizer-fork 3.3.2's `EspeakBackend("en-gb", preserve_punctuation=True,
//! with_stress=True, tie="^")`. That backend cuts the text at its punctuation marks, gives each
//! piece to `espeak_TextToPhonemes` (IPA, with a tie), cleans each output, and puts the marks
//! back. misaki then maps eSpeak's phonemes to its own. This module does all of that; only the
//! `espeak_TextToPhonemes` loop is outside.

use crate::pyunicode as py;

/// espeak_TextToPhonemes as phonemizer-fork calls it, in [`PHONEME_MODE`]: the phonemes of each
/// clause of `text`, joined by a space.
pub trait Espeak {
    /// The raw eSpeak NG output for `text`, British voice `gmw/en`.
    fn text_to_phonemes(&mut self, text: &str) -> String;

    /// The raw eSpeak NG output for `text`, Brazilian voice `pt-br`. The wasm impl calls the
    /// `text-to-phonemes-pt-br` export. English tests never call this.
    fn text_to_phonemes_pt_br(&mut self, text: &str) -> String {
        let _ = text;
        String::new()
    }

    /// The raw eSpeak NG output for `text`, the eSpeak voice `es-419` (not our language id `es`). The wasm impl calls
    /// the `text-to-phonemes-es419` export. English tests never call this.
    fn text_to_phonemes_es_419(&mut self, text: &str) -> String {
        let _ = text;
        String::new()
    }
}

/// phonemizer's `phonememode`: IPA (0x02), with a tie (0x80), the tie U+0361.
pub const PHONEME_MODE: i32 = 0x02 | (0x01 << 7) | (0x361 << 8);

const MARKS: &str = ";:,.!?¡¿—…\"«»“”(){}[]";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Position {
    Begin,
    End,
    Inside,
    Alone,
}

/// The matches of phonemizer's `(\s*[MARKS]+\s*)+` in `line`, as byte ranges.
fn find_marks(line: &str) -> Vec<(usize, usize)> {
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    // One `\s*[MARKS]+\s*` from `start`: its end, or none.
    let one = |start: usize| -> Option<usize> {
        let mut j = start;
        while j < chars.len() && py::char_is_space(chars[j].1) {
            j += 1;
        }
        let marks_start = j;
        while j < chars.len() && MARKS.contains(chars[j].1) {
            j += 1;
        }
        if j == marks_start {
            return None;
        }
        while j < chars.len() && py::char_is_space(chars[j].1) {
            j += 1;
        }
        Some(j)
    };
    let byte = |i: usize| if i < chars.len() { chars[i].0 } else { line.len() };
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        match one(i) {
            None => i += 1,
            Some(mut end) => {
                while let Some(next) = one(end) {
                    end = next;
                }
                out.push((byte(i), byte(end)));
                i = end;
            }
        }
    }
    out
}

/// `Punctuation.preserve` of one line: the pieces to phonemize (no empty ones) and the marks.
fn preserve(line: &str) -> (Vec<String>, Vec<(String, Position)>) {
    let matches = find_marks(line);
    if matches.is_empty() {
        return (if line.is_empty() { vec![] } else { vec![line.to_string()] }, vec![]);
    }
    if matches.len() == 1 && matches[0] == (0, line.len()) {
        return (vec![], vec![(line.to_string(), Position::Alone)]);
    }
    let count = matches.len();
    let mut marks = Vec::with_capacity(count);
    for (k, &(start, end)) in matches.iter().enumerate() {
        let text = &line[start..end];
        let position = if k == 0 && line.starts_with(text) {
            Position::Begin
        } else if k == count - 1 && line.ends_with(text) {
            Position::End
        } else {
            Position::Inside
        };
        marks.push((text.to_string(), position));
    }
    let mut pieces = Vec::new();
    let mut rest = line.to_string();
    for (mark, _) in &marks {
        // `line.split(mark)`: the text before the first occurrence, and the rest after it.
        match rest.find(mark.as_str()) {
            Some(at) => {
                pieces.push(rest[..at].to_string());
                rest = rest[at + mark.len()..].to_string();
            }
            None => {
                pieces.push(std::mem::take(&mut rest));
            }
        }
    }
    pieces.push(rest);
    (pieces.into_iter().filter(|p| !p.is_empty()).collect(), marks)
}

/// `EspeakBackend._postprocess_line`, with the stress kept, the tie `^`, the word separator ' '
/// and no strip.
fn postprocess_line(line: &str) -> String {
    let line = line.trim_matches(py::char_is_space).replace('\n', " ").replace("  ", " ");
    let line = collapse_underscores(&line).replace("_ ", " ");
    if line.is_empty() {
        return String::new();
    }
    let mut out = String::new();
    for word in line.split(' ') {
        out.push_str(&word.trim_matches(py::char_is_space).replace('\u{361}', "^"));
        out.push(' ');
    }
    out
}

/// `re.sub(r'_+', '_', line)`.
fn collapse_underscores(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut last = false;
    for c in line.chars() {
        if !(c == '_' && last) {
            out.push(c);
        }
        last = c == '_';
    }
    out
}

/// `Punctuation.restore` of one line (every mark has index 0), word separator ' ', no strip.
fn restore(mut text: Vec<String>, marks: Vec<(String, Position)>) -> Vec<String> {
    let mut marks = std::collections::VecDeque::from(marks);
    let mut out = Vec::new();
    let mut pos = 0usize;
    while !text.is_empty() || !marks.is_empty() {
        if marks.is_empty() {
            for mut line in text.drain(..) {
                if !line.ends_with(' ') {
                    line.push(' ');
                }
                out.push(line);
            }
        } else if text.is_empty() {
            out.push(marks.drain(..).map(|(m, _)| m).collect());
        } else if pos == 0 {
            let Some((mark, position)) = marks.pop_front() else { break };
            if text[0].ends_with(' ') {
                text[0].pop();
            }
            let space = if mark.ends_with(' ') { "" } else { " " };
            match position {
                Position::Begin => text[0] = format!("{mark}{}", text[0]),
                Position::End => {
                    out.push(format!("{}{mark}{space}", text.remove(0)));
                    pos += 1;
                }
                Position::Alone => {
                    out.push(format!("{mark}{space}"));
                    pos += 1;
                }
                Position::Inside => {
                    if text.len() == 1 {
                        text[0].push_str(&mark);
                    } else {
                        let first = text.remove(0);
                        text[0] = format!("{first}{mark}{}", text[0]);
                    }
                }
            }
        } else {
            out.push(text.remove(0));
            pos += 1;
        }
    }
    out
}

/// misaki's `EspeakFallback.E2M`, in its order (longest first).
const E2M: [(&str, &str); 20] = [
    ("ʔˌn\u{329}", "ʔn"),
    ("ʔn\u{329}", "ʔn"),
    ("a^ɪ", "I"),
    ("a^ʊ", "W"),
    ("d^ʒ", "ʤ"),
    ("e^ɪ", "A"),
    ("t^ʃ", "ʧ"),
    ("ɔ^ɪ", "Y"),
    ("ə^l", "ᵊl"),
    ("ʲo", "jo"),
    ("ʲə", "jə"),
    ("e", "A"),
    ("ʲ", ""),
    ("ɚ", "əɹ"),
    ("r", "ɹ"),
    ("x", "k"),
    ("ç", "k"),
    ("ɐ", "ə"),
    ("ɬ", "l"),
    ("\u{303}", ""),
];

/// misaki 0.9.4 `EspeakG2P` with the version left unset, in Python's `sorted` order. Not the
/// English `EspeakFallback` map: that one rewrites `ɐ`, `ɾ` and the nasal tilde.
const G2P_E2M: &[(&str, &str)] = &[
    ("a^ɪ", "I"),
    ("a^ʊ", "W"),
    ("d^z", "ʣ"),
    ("d^ʒ", "ʤ"),
    ("e^ɪ", "A"),
    ("o^ʊ", "O"),
    ("s^s", "S"),
    ("t^s", "ʦ"),
    ("t^ʃ", "ʧ"),
    ("ɔ^ɪ", "Y"),
    ("ə^ʊ", "Q"),
];

/// «» become curly quotes, then () become «», as `EspeakG2P.__call__` does before eSpeak.
fn prepare_g2p(text: &str) -> String {
    text.replace('«', "\u{201C}").replace('»', "\u{201D}").replace('(', "«").replace(')', "»")
}

/// phonemizer `remove-flags`: if a `(lang)` flag is present, every `(...)` run goes.
fn remove_language_flags(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let flag_at = |start: usize| -> Option<usize> {
        if chars.get(start) != Some(&'(') {
            return None;
        }
        let end = chars[start + 1..].iter().position(|c| *c == ')')?;
        if end == 0 {
            return None;
        }
        Some(start + 1 + end)
    };
    if !(0..chars.len()).any(|i| flag_at(i).is_some()) {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        if let Some(end) = flag_at(i) {
            i = end + 1;
            continue;
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// misaki 0.9.4 `EspeakG2P` with the version left unset, over the raw phonemes that `raw`
/// gives for each piece: the preparation, the punctuation, the tie and the `E2M` map that
/// `EspeakG2P` applies for every language. The English G2P and `fallback` are not used.
fn espeak_g2p_with(text: &str, raw: impl FnMut(&str) -> String) -> String {
    let prepared = prepare_g2p(text);
    let (pieces, marks) = preserve(&prepared);
    let mut raw = raw;
    let phonemized: Vec<String> =
        pieces.iter().map(|piece| postprocess_line(&raw(piece))).collect();
    let mut phonemes = remove_language_flags(&restore(phonemized, marks).concat());
    phonemes = phonemes.trim_matches(py::char_is_space).to_string();
    for (old, new) in G2P_E2M {
        phonemes = phonemes.replace(old, new);
    }
    phonemes.replace(['^', '-'], "").replace('«', "(").replace('»', ")")
}

/// Kokoro's Portuguese front end: misaki 0.9.4 `EspeakG2P("pt-br")`, version left unset.
/// `espeak` must be the `pt-br` voice.
pub fn espeak_g2p(text: &str, espeak: &mut dyn Espeak) -> String {
    espeak_g2p_with(text, |piece| espeak.text_to_phonemes_pt_br(piece))
}

/// Kokoro's Spanish front end: misaki 0.9.4 `EspeakG2P("es-419")`, version left unset.
/// `espeak` must be the eSpeak voice `es-419` (not our language id `es`): no `/θ/` (`c` before `e`/`i`
/// and `z` are `/s/`) and `/ʝ/` for `ll`.
pub fn espeak_g2p_es(text: &str, espeak: &mut dyn Espeak) -> String {
    espeak_g2p_with(text, |piece| espeak.text_to_phonemes_es_419(piece))
}

/// misaki's `EspeakFallback.__call__` (British) for a word whose text is `text`: its phonemes,
/// or `None` when phonemizer gives no line.
pub fn fallback(text: &str, espeak: &mut dyn Espeak) -> Option<String> {
    let (pieces, marks) = preserve(text);
    let phonemized = pieces.iter().map(|p| postprocess_line(&espeak.text_to_phonemes(p))).collect();
    let first = restore(phonemized, marks).into_iter().next()?;
    let mut ps = first.trim_matches(py::char_is_space).to_string();
    for (old, new) in E2M {
        ps = ps.replace(old, new);
    }
    // re.sub(r'(\S)̩', r'ᵊ\1', ps)
    let chars: Vec<char> = ps.chars().collect();
    let mut out = String::with_capacity(ps.len() + 8);
    let mut i = 0;
    while i < chars.len() {
        if i + 1 < chars.len() && chars[i + 1] == '\u{329}' && !py::char_is_space(chars[i]) {
            out.push('ᵊ');
            out.push(chars[i]);
            i += 2;
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    let ps = out
        .replace('\u{329}', "")
        .replace("e^ə", "ɛː")
        .replace("iə", "ɪə")
        .replace("ə^ʊ", "Q")
        .replace('o', "ɔ")
        .replace('ɾ', "T")
        .replace('ʔ', "t");
    Some(ps.replace('^', ""))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn punctuation() {
        assert_eq!(
            preserve("join.onnx"),
            (s(&["join", "onnx"]), vec![(".".into(), Position::Inside)])
        );
        assert_eq!(preserve("..."), (vec![], vec![("...".into(), Position::Alone)]));
        assert_eq!(
            preserve("(a, b.)"),
            (
                s(&["a", "b"]),
                vec![
                    ("(".into(), Position::Begin),
                    (", ".into(), Position::Inside),
                    (".)".into(), Position::End)
                ]
            )
        );
        assert_eq!(postprocess_line(" d͡ʒˈɔ͡ɪn__ x "), "d^ʒˈɔ^ɪn x ");
        assert_eq!(restore(s(&["a ", "b "]), vec![(".".into(), Position::Inside)]), s(&["a.b "]));
        assert_eq!(restore(vec![], vec![("..".into(), Position::Alone)]), s(&[".."]));
    }

    struct RawPt;
    impl Espeak for RawPt {
        fn text_to_phonemes(&mut self, _: &str) -> String {
            String::new()
        }
        fn text_to_phonemes_pt_br(&mut self, text: &str) -> String {
            if text == "coração" { "kˌoɾasˈɐ̃\u{361}ʊ̃".into() } else { String::new() }
        }
    }

    #[test]
    fn portuguese_coracao_keeps_the_nasal_vowel() {
        assert_eq!(espeak_g2p("coração", &mut RawPt), "kˌoɾasˈɐ̃ʊ̃");
    }

    struct RawEs;
    impl Espeak for RawEs {
        fn text_to_phonemes(&mut self, _: &str) -> String {
            String::new()
        }
        fn text_to_phonemes_es_419(&mut self, text: &str) -> String {
            match text {
                "cielo" => "sjˈelo".into(),
                "veinticuatro" => "βe\u{361}ɪntikwˈatɾo".into(),
                _ => String::new(),
            }
        }
    }

    #[test]
    fn spanish_cielo_and_the_tie_map_of_espeak_g2p() {
        assert_eq!(espeak_g2p_es("cielo", &mut RawEs), "sjˈelo");
        // The tie becomes `^` in postprocess, then `e^ɪ` is `A` in Kokoro's symbols.
        assert_eq!(espeak_g2p_es("veinticuatro", &mut RawEs), "βAntikwˈatɾo");
    }
}
