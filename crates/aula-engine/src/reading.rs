//! The shape of the readings of words: of `pronounce`, and of the project lexicon
//! (`theme.narration.lexicon`). They are JS values with no types: the host gives their JSON
//! (`undefined` as `null`), and the engine reads it in its order.

use serde::de::{Deserialize, Deserializer, MapAccess, SeqAccess, Visitor};

use crate::bindings::exports::aula::engine::engine::{LexiconEntry, WordReading};

/// A JSON value with the keys of each object in their order.
#[derive(Debug)]
pub(crate) enum Json {
    Null,
    Bool,
    Number,
    String(String),
    Array,
    Object(Vec<(String, Json)>),
}

impl<'de> Deserialize<'de> for Json {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Json, D::Error> {
        struct Read;
        impl<'de> Visitor<'de> for Read {
            type Value = Json;
            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("a JSON value")
            }
            fn visit_unit<E>(self) -> Result<Json, E> {
                Ok(Json::Null)
            }
            fn visit_bool<E>(self, _: bool) -> Result<Json, E> {
                Ok(Json::Bool)
            }
            fn visit_i64<E>(self, _: i64) -> Result<Json, E> {
                Ok(Json::Number)
            }
            fn visit_u64<E>(self, _: u64) -> Result<Json, E> {
                Ok(Json::Number)
            }
            fn visit_f64<E>(self, _: f64) -> Result<Json, E> {
                Ok(Json::Number)
            }
            fn visit_str<E>(self, v: &str) -> Result<Json, E> {
                Ok(Json::String(v.to_string()))
            }
            fn visit_string<E>(self, v: String) -> Result<Json, E> {
                Ok(Json::String(v))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Json, A::Error> {
                while seq.next_element::<Json>()?.is_some() {}
                Ok(Json::Array)
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Json, A::Error> {
                let mut out = vec![];
                while let Some((k, v)) = map.next_entry::<String, Json>()? {
                    out.push((k, v));
                }
                Ok(Json::Object(out))
            }
        }
        d.deserialize_any(Read)
    }
}

impl Json {
    /// The value of the JSON text `text`: null for a text that is not JSON.
    pub(crate) fn parse(text: &str) -> Json {
        serde_json::from_str(text).unwrap_or(Json::Null)
    }

    fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Object(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    fn string(&self) -> Option<&str> {
        match self {
            Json::String(s) => Some(s),
            _ => None,
        }
    }
}

/// The form of a reading, for the hints.
pub(crate) const READING_FORM: &str =
    "{ say: \"words\" }, { phonemes: { aula: \"fˈQnimz\" } } or both";

/// `s` as a JSON string (`JSON.stringify`).
pub(crate) fn quoted(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

/// The problem of the shape of `reading`, or None when it is a reading: a key that is not `say`
/// or `phonemes`, a `say` that is not a string, a provider in `phonemes` that does not read
/// phonemes, and a reading with no `say` and no phonemes.
pub(crate) fn reading_problem(reading: &Json) -> Option<String> {
    let Json::Object(entries) = reading else {
        return Some("it is not an object".into());
    };
    if let Some((key, _)) = entries.iter().find(|(k, _)| k != "say" && k != "phonemes") {
        return Some(format!("{} is not a key of a reading (say or phonemes)", quoted(key)));
    }
    let say = reading.get("say");
    if say.is_some_and(|s| s.string().is_none()) {
        return Some("its say is not a string".into());
    }
    let phonemes = reading.get("phonemes");
    if let Some(phonemes) = phonemes {
        let Json::Object(providers) = phonemes else {
            return Some("its phonemes are not an object of providers, { aula: string }".into());
        };
        for (provider, value) in providers {
            if provider == "phonon" {
                return Some(format!(
                    "{provider} reads text, not phonemes: its voices say the say of the reading"
                ));
            }
            if provider != "aula" {
                return Some(format!(
                    "{} is not a provider of voices that reads phonemes (aula)",
                    quoted(provider)
                ));
            }
            if value.string().is_none() {
                return Some(format!("its phonemes for {provider} are not a string"));
            }
        }
    }
    let has_phonemes = matches!(phonemes, Some(Json::Object(p)) if !p.is_empty());
    if say.is_none() && !has_phonemes {
        return Some("it has no say and no phonemes".into());
    }
    None
}

/// `reading` in the engine's form, or None when its shape has a problem.
fn word_reading(reading: &Json) -> Option<WordReading> {
    if reading_problem(reading).is_some() {
        return None;
    }
    Some(WordReading {
        say: reading.get("say").and_then(Json::string).map(str::to_string),
        phonemes: reading
            .get("phonemes")
            .and_then(|p| p.get("aula"))
            .and_then(Json::string)
            .map(str::to_string),
    })
}

/// The entries of the lexicon `lexicon` in the engine's form, in its order. A reading with the
/// wrong shape is left out: [`lexicon_shapes`] gives it.
pub(crate) fn lexicon_entries(lexicon: &Json) -> Vec<LexiconEntry> {
    let Json::Object(entries) = lexicon else { return vec![] };
    entries
        .iter()
        .filter_map(|(word, value)| {
            word_reading(value).map(|reading| LexiconEntry { word: word.clone(), reading })
        })
        .collect()
}

/// The problems of the shape of `lexicon`, each a message and a hint: a lexicon that is not an
/// object, and a reading with the wrong shape.
pub(crate) fn lexicon_shapes(lexicon: &Json) -> Vec<(String, String)> {
    let Json::Object(entries) = lexicon else {
        return vec![(
            "lexicon: give an object of words and their readings".into(),
            format!("lexicon: {{ word: {READING_FORM} }}"),
        )];
    };
    entries
        .iter()
        .filter_map(|(word, reading)| {
            reading_problem(reading).map(|problem| {
                (
                    format!("lexicon: the reading of {}: {problem}", quoted(word)),
                    format!("give the reading as {READING_FORM}"),
                )
            })
        })
        .collect()
}

/// The reading of `pronounce(written, reading)`, or the message and the hint of its shape.
pub(crate) fn pronounce_reading(
    written: Option<&str>,
    reading: &Json,
) -> Result<WordReading, (String, String)> {
    let usage = format!("pronounce(\"word\", {READING_FORM})");
    let Some(written) = written else {
        return Err(("pronounce: the written word must be a string".into(), usage));
    };
    match reading_problem(reading) {
        Some(problem) => {
            Err((format!("pronounce: the reading of {}: {problem}", quoted(written)), usage))
        }
        None => Ok(word_reading(reading).unwrap_or(WordReading { say: None, phonemes: None })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn problem(json: &str) -> Option<String> {
        reading_problem(&Json::parse(json))
    }

    #[test]
    fn a_reading_has_a_say_phonemes_for_aula_or_both() {
        assert_eq!(problem(r#"{"say":"gigabytes"}"#), None);
        assert_eq!(problem(r#"{"phonemes":{"aula":"ɡˈɪɡəbˌIts"}}"#), None);
        assert_eq!(problem(r#"{"say":"M object","phonemes":{"aula":"ˈɛm"}}"#), None);
    }

    #[test]
    fn each_wrong_shape_has_its_problem() {
        assert_eq!(problem("3").as_deref(), Some("it is not an object"));
        assert_eq!(problem("null").as_deref(), Some("it is not an object"));
        assert_eq!(
            problem(r#"{"sya":"x","foo":1}"#).as_deref(),
            Some("\"sya\" is not a key of a reading (say or phonemes)")
        );
        assert_eq!(problem(r#"{"say":null}"#).as_deref(), Some("its say is not a string"));
        assert_eq!(
            problem(r#"{"phonemes":"x"}"#).as_deref(),
            Some("its phonemes are not an object of providers, { aula: string }")
        );
        assert_eq!(
            problem(r#"{"phonemes":{"phonon":"x"}}"#).as_deref(),
            Some("phonon reads text, not phonemes: its voices say the say of the reading")
        );
        assert_eq!(
            problem(r#"{"phonemes":{"kokoro":"x"}}"#).as_deref(),
            Some("\"kokoro\" is not a provider of voices that reads phonemes (aula)")
        );
        assert_eq!(
            problem(r#"{"phonemes":{"aula":3}}"#).as_deref(),
            Some("its phonemes for aula are not a string")
        );
        assert_eq!(problem("{}").as_deref(), Some("it has no say and no phonemes"));
        assert_eq!(problem(r#"{"phonemes":{}}"#).as_deref(), Some("it has no say and no phonemes"));
    }

    #[test]
    fn a_lexicon_keeps_its_order_and_leaves_out_a_wrong_reading() {
        let lexicon = Json::parse(r#"{"zeta":{"say":"z"},"GB":{"sya":"x"},"alpha":{"say":"a"}}"#);
        let words: Vec<String> = lexicon_entries(&lexicon).into_iter().map(|e| e.word).collect();
        assert_eq!(words, ["zeta", "alpha"]);
        assert_eq!(
            lexicon_shapes(&lexicon),
            [(
                "lexicon: the reading of \"GB\": \"sya\" is not a key of a reading (say or phonemes)"
                    .to_string(),
                format!("give the reading as {READING_FORM}")
            )]
        );
        assert_eq!(lexicon_shapes(&Json::parse("[]")).len(), 1);
    }
}
