//! The words of the spoken phonemes: word times from the model's own durations, with no second
//! model.
//!
//! The model gives the frames of each token. In context, a phonemizer reads a word differently:
//! it joins short words ("from the" is one spoken word) and it changes the sounds at word edges
//! ("the" before a vowel). So the spoken words do not match the written words one to one. Each
//! written word is read alone, and its sounds are aligned to the spoken sounds with the fewest
//! edits. Each spoken sound then belongs to one written word.

/// One spoken phoneme and its samples: `start..end`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Phone {
    /// The phoneme.
    pub(crate) phoneme: char,
    /// Its first sample.
    pub(crate) start: i64,
    /// The sample after its last one.
    pub(crate) end: i64,
}

/// The samples of one word: `start..end`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Span {
    /// Its first sample.
    pub(crate) start: i64,
    /// The sample after its last one.
    pub(crate) end: i64,
}

/// The span of each word whose sounds read alone are `read[i]`, from `spoken`, the sounds of the
/// speech in order with their samples. Give only the sounds in both: no spaces, marks or stress
/// marks.
///
/// The sounds of the words read alone are aligned to the spoken sounds with the fewest edits. A
/// spoken sound that matches or replaces a read sound belongs to the word of that sound. A spoken
/// sound with no read sound belongs to the word before it. A word with no spoken sound (a dash)
/// starts and ends where the word before it ends.
pub(crate) fn align_words(spoken: &[Phone], read: &[Vec<char>]) -> Vec<Span> {
    let (phones, owner): (Vec<char>, Vec<usize>) =
        read.iter().enumerate().flat_map(|(w, word)| word.iter().map(move |&p| (p, w))).unzip();
    let (n, m) = (phones.len(), spoken.len());
    let width = m + 1;
    // cost[i * width + j]: the fewest edits from the first i read sounds to the first j spoken.
    let mut cost = vec![0u32; (n + 1) * width];
    let differ = |i: usize, j: usize| u32::from(phones[i - 1] != spoken[j - 1].phoneme);
    for i in 0..=n {
        cost[i * width] = i as u32;
    }
    for (j, first) in cost.iter_mut().take(width).enumerate() {
        *first = j as u32;
    }
    for i in 1..=n {
        for j in 1..=m {
            cost[i * width + j] = (cost[(i - 1) * width + j - 1] + differ(i, j))
                .min(cost[(i - 1) * width + j] + 1)
                .min(cost[i * width + j - 1] + 1);
        }
    }
    // Walk back from the end: each spoken sound gets the word of the read sound that it matches
    // or replaces, or of the read sound before the gap that it fills.
    let mut word: Vec<Option<usize>> = vec![None; m];
    let (mut i, mut j) = (n, m);
    while j > 0 {
        let here = cost[i * width + j];
        if i > 0 && here == cost[(i - 1) * width + j - 1] + differ(i, j) {
            word[j - 1] = Some(owner[i - 1]);
            i -= 1;
            j -= 1;
        } else if i > 0 && here == cost[(i - 1) * width + j] + 1 {
            i -= 1;
        } else {
            word[j - 1] = owner.get(i.saturating_sub(1)).copied().or(Some(0));
            j -= 1;
        }
    }
    let mut found: Vec<Option<Span>> = vec![None; read.len()];
    for (phone, w) in spoken.iter().zip(&word) {
        let Some(w) = *w else { continue };
        let Some(span) = found.get_mut(w) else { continue };
        let start = span.map_or(phone.start, |s| s.start);
        *span = Some(Span { start, end: phone.end });
    }
    let mut last = 0;
    found
        .into_iter()
        .map(|span| match span {
            Some(s) if s.start >= last => {
                last = s.end;
                s
            }
            _ => Span { start: last, end: last },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One phone for each character, 10 samples each.
    fn timed(phones: &str) -> Vec<Phone> {
        phones
            .chars()
            .enumerate()
            .map(|(i, phoneme)| Phone { phoneme, start: i as i64 * 10, end: (i as i64 + 1) * 10 })
            .collect()
    }

    /// Each word with the spoken phones of its span.
    fn covered(text: &str, phones: &str, read: &[&str]) -> Vec<String> {
        let read: Vec<Vec<char>> = read.iter().map(|w| w.chars().collect()).collect();
        let chars: Vec<char> = phones.chars().collect();
        let spans = align_words(&timed(phones), &read);
        text.split(' ')
            .zip(spans)
            .map(|(word, s)| {
                let said: String =
                    chars[(s.start / 10) as usize..(s.end / 10) as usize].iter().collect();
                format!("{word} {said}")
            })
            .collect()
    }

    #[test]
    fn words_that_the_speech_joins_keep_their_own_phones() {
        assert_eq!(
            covered("from the text", "frmdətekst", &["from", "di", "tekst"]),
            ["from frm", "the də", "text tekst"]
        );
    }

    #[test]
    fn a_spoken_phone_that_no_word_reads_belongs_to_the_word_before_it() {
        assert_eq!(covered("one two", "wanxtu", &["wan", "tu"]), ["one wanx", "two tu"]);
    }

    #[test]
    fn a_word_with_no_spoken_phone_starts_where_the_word_before_it_ends() {
        let spans = align_words(&timed("ab"), &[vec!['a'], vec![], vec!['b']]);
        assert_eq!(
            spans,
            [Span { start: 0, end: 10 }, Span { start: 10, end: 10 }, Span { start: 10, end: 20 }]
        );
    }
}
