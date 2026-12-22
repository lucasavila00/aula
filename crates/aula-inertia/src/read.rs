//! Reads the body of an action, the query and the path parameters of a page into their types. It reads
//! all the fields, and gives one text with all the errors: the text of the Beff parsers of the TypeScript
//! server.

use serde::de::value::{Error, StrDeserializer};
use serde::de::{
    DeserializeOwned, DeserializeSeed, Deserializer, Error as _, IntoDeserializer, MapAccess,
    Visitor,
};
use serde::forward_to_deserialize_any;
use serde_json::{Map, Value};

use crate::page::number_text;

/// The errors of the fields: the name of each and its text.
type Errors = Vec<(String, String)>;

/// The value of the JSON `body`.
pub(crate) fn read_body<T: DeserializeOwned>(body: &Value) -> Result<T, String> {
    let Value::Object(values) = body else {
        return Err(format!("expected object, received: {}", received(Some(body))));
    };
    read(values, false)
}

/// The value of `texts`, of a path or a query. A text is a number where its field is a number.
pub(crate) fn read_texts<T: DeserializeOwned>(
    texts: impl Iterator<Item = (String, String)>,
) -> Result<T, String> {
    let mut values = Map::new();
    for (name, text) in texts {
        // The first value of a name counts.
        values.entry(name).or_insert(Value::String(text));
    }
    read(&values, true)
}

/// The names of the fields that `T` needs.
///
/// # Panics
///
/// When `T` has a field that this module does not read.
pub(crate) fn needed<T: DeserializeOwned>() -> Vec<String> {
    let mut errors = Errors::new();
    let empty = Object { values: &Map::new(), texts: false, errors: &mut errors };
    if let Err(error) = T::deserialize(empty) {
        panic!("{}: {error}", std::any::type_name::<T>());
    }
    errors.into_iter().map(|(name, _)| name).collect()
}

fn read<T: DeserializeOwned>(values: &Map<String, Value>, texts: bool) -> Result<T, String> {
    let mut errors = Errors::new();
    let value = T::deserialize(Object { values, texts, errors: &mut errors })
        .map_err(|error| error.to_string())?;
    // The parsers of Beff have their fields in this order.
    errors.sort();
    match errors.as_slice() {
        [] => Ok(value),
        [(name, error)] => Err(format!("({name}) {error}")),
        _ => {
            let lines = errors
                .iter()
                .take(10)
                .enumerate()
                .map(|(at, (name, error))| format!("#{at} ({name}) {error}"));
            Err(lines.collect::<Vec<_>>().join(" | "))
        }
    }
}

/// How an error shows the value that it got.
fn received(value: Option<&Value>) -> String {
    match value {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(Value::Bool(value)) => value.to_string(),
        Some(Value::Number(number)) => {
            number.as_f64().map_or_else(|| number.to_string(), number_text)
        }
        Some(Value::String(text)) => format!("\"{text}\""),
        Some(Value::Array(_)) => "Array".into(),
        Some(Value::Object(_)) => "Object".into(),
    }
}

/// Reads a struct. A field with a wrong value adds an error, and gets a value that nobody sees.
struct Object<'a> {
    values: &'a Map<String, Value>,
    texts: bool,
    errors: &'a mut Errors,
}

impl<'de> Deserializer<'de> for Object<'_> {
    type Error = Error;

    fn deserialize_struct<V: Visitor<'de>>(
        self,
        _name: &'static str,
        fields: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value, Error> {
        if fields.is_empty() {
            let never = |(name, value): (&String, _)| {
                (name.clone(), format!("expected never, received: {}", received(Some(value))))
            };
            self.errors.extend(self.values.iter().map(never));
        }
        visitor.visit_map(FieldsOf { object: self, fields: fields.iter(), name: "" })
    }

    fn deserialize_unit<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        visitor.visit_unit()
    }

    fn deserialize_any<V: Visitor<'de>>(self, _visitor: V) -> Result<V::Value, Error> {
        Err(Error::custom("a path, a query or a body is a struct or ()"))
    }

    forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string bytes byte_buf option
        unit_struct newtype_struct seq tuple tuple_struct map enum identifier ignored_any
    }
}

struct FieldsOf<'a> {
    object: Object<'a>,
    fields: std::slice::Iter<'static, &'static str>,
    name: &'static str,
}

impl<'de> MapAccess<'de> for FieldsOf<'_> {
    type Error = Error;

    fn next_key_seed<K: DeserializeSeed<'de>>(
        &mut self,
        seed: K,
    ) -> Result<Option<K::Value>, Error> {
        let Some(name) = self.fields.next() else { return Ok(None) };
        self.name = name;
        let name: StrDeserializer<Error> = name.into_deserializer();
        seed.deserialize(name).map(Some)
    }

    fn next_value_seed<S: DeserializeSeed<'de>>(&mut self, seed: S) -> Result<S::Value, Error> {
        seed.deserialize(Field {
            name: self.name,
            value: self.object.values.get(self.name),
            texts: self.object.texts,
            optional: false,
            errors: self.object.errors,
        })
    }
}

struct Field<'a> {
    name: &'static str,
    value: Option<&'a Value>,
    texts: bool,
    optional: bool,
    errors: &'a mut Errors,
}

impl Field<'_> {
    fn wrong(self, expected: &str) {
        let received = received(self.value);
        let error = if self.optional {
            format!(
                "Failed to decode one of (expected nullish value | {expected}), received: {received}"
            )
        } else {
            format!("{expected}, received: {received}")
        };
        self.errors.push((self.name.into(), error));
    }
}

impl<'de> Deserializer<'de> for Field<'_> {
    type Error = Error;

    fn deserialize_string<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        let text = self.value.and_then(Value::as_str);
        if text.is_none() {
            self.wrong("expected string");
        }
        visitor.visit_str(text.unwrap_or_default())
    }

    fn deserialize_f64<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        let number = match self.value {
            Some(Value::String(text)) if self.texts => decimal(text),
            value => value.and_then(Value::as_f64),
        };
        if number.is_none() {
            self.wrong("expected number");
        }
        visitor.visit_f64(number.unwrap_or_default())
    }

    fn deserialize_bool<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        let value = self.value.and_then(Value::as_bool);
        if value.is_none() {
            self.wrong("expected boolean");
        }
        visitor.visit_bool(value.unwrap_or_default())
    }

    fn deserialize_enum<V: Visitor<'de>>(
        self,
        _name: &'static str,
        variants: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value, Error> {
        let known = self.value.and_then(|value| variants.iter().find(|variant| value == **variant));
        if known.is_none() {
            let mut texts: Vec<_> =
                variants.iter().map(|variant| format!("\"{variant}\"")).collect();
            texts.sort();
            let expected = if self.optional {
                texts.iter().map(|text| format!("expected {text}")).collect::<Vec<_>>().join(" | ")
            } else {
                format!("expected one of {}", texts.join(", "))
            };
            self.wrong(&expected);
        }
        let variant: StrDeserializer<Error> = known.unwrap_or(&variants[0]).into_deserializer();
        visitor.visit_enum(variant)
    }

    fn deserialize_option<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        match self.value {
            None | Some(Value::Null) => visitor.visit_none(),
            Some(_) => visitor.visit_some(Self { optional: true, ..self }),
        }
    }

    fn deserialize_any<V: Visitor<'de>>(self, _visitor: V) -> Result<V::Value, Error> {
        Err(Error::custom(format!(
            "the field {} is not a String, an f64, a bool or an enum of texts",
            self.name
        )))
    }

    forward_to_deserialize_any! {
        i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 char str bytes byte_buf unit unit_struct
        newtype_struct seq tuple tuple_struct map struct identifier ignored_any
    }
}

/// The number of a decimal text: `30`, `-1.5`. `030`, `+1` and `1e3` are texts.
fn decimal(text: &str) -> Option<f64> {
    let digits = |text: &str| !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit());
    let size = text.strip_prefix('-').unwrap_or(text);
    let (whole, part) =
        size.split_once('.').map_or((size, None), |(whole, part)| (whole, Some(part)));
    let valid =
        digits(whole) && (whole == "0" || !whole.starts_with('0')) && part.is_none_or(digits);
    if valid { text.parse().ok().filter(|number: &f64| number.is_finite()) } else { None }
}
