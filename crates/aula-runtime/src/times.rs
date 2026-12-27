//! The predicted times of the sentences. They are in the memory of the process, and in no file: to predict a time is about as
//! fast as to read a small file.

use std::collections::HashMap;
use std::ops::Range;

use aula_narration::speech::SentenceTime;

/// The most numbers of all the values: 8 MB.
const MOST: usize = (8 << 20) / size_of::<u32>();

/// The table of a process, with the numbers of all the values one after the other. So a new sentence allocates nothing, but for
/// the growth of the two parts. When it is full, it starts again and keeps its memory.
#[derive(Default)]
pub struct Times {
    /// The place of each value in `numbers`, by the hash of its sentence.
    places: HashMap<[u8; 32], Range<u32>>,
    /// Of a sentence with speech: its samples, the number of its spoken words, and the start of each word. Of another one:
    /// `NO_PHONEMES` or `NO_SPOKEN`.
    numbers: Vec<u32>,
}

const NO_PHONEMES: [u32; 1] = [0];
const NO_SPOKEN: [u32; 1] = [1];

impl Times {
    /// The time of the sentence with the hash `key`.
    pub fn get(&self, key: &[u8; 32]) -> Option<SentenceTime> {
        let place = self.places.get(key)?;
        Some(match &self.numbers[place.start as usize..place.end as usize] {
            &[samples, spoken, ref words @ ..] => {
                SentenceTime::Spoken { samples, words: words.to_vec(), spoken }
            }
            one if *one == NO_PHONEMES => SentenceTime::NoPhonemes,
            _ => SentenceTime::NoSpoken,
        })
    }

    /// Keeps the time of the sentence with the hash `key`.
    pub fn put(&mut self, key: [u8; 32], time: &SentenceTime) {
        let head;
        let (head, words): (&[u32], &[u32]) = match time {
            SentenceTime::NoPhonemes => (&NO_PHONEMES, &[]),
            SentenceTime::NoSpoken => (&NO_SPOKEN, &[]),
            SentenceTime::Spoken { samples, words, spoken } => {
                head = [*samples, *spoken];
                (&head, words)
            }
        };
        if self.numbers.len() + head.len() + words.len() > MOST {
            self.places.clear();
            self.numbers.clear();
        }
        let start = self.numbers.len() as u32;
        self.numbers.extend_from_slice(head);
        self.numbers.extend_from_slice(words);
        self.places.insert(key, start..self.numbers.len() as u32);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_table_starts_again_in_the_same_memory() {
        let mut times = Times::default();
        let key = |i: u32| {
            let mut key = [0; 32];
            key[..4].copy_from_slice(&i.to_le_bytes());
            key
        };
        let time = |i: u32| match i {
            0 => SentenceTime::NoPhonemes,
            1 => SentenceTime::NoSpoken,
            _ => SentenceTime::Spoken { samples: i, words: vec![i; 1000], spoken: 7 },
        };
        let fits = 2 + (MOST - 2) as u32 / 1002;
        for i in 0..fits {
            times.put(key(i), &time(i));
        }
        assert!((0..fits).all(|i| times.get(&key(i)) == Some(time(i))));
        let memory = (times.numbers.capacity(), times.places.capacity());
        times.put(key(fits), &time(fits));
        assert_eq!((times.get(&key(0)), times.get(&key(fits))), (None, Some(time(fits))));
        assert_eq!((times.numbers.capacity(), times.places.capacity()), memory);
    }
}
