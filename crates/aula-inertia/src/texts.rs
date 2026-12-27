//! Reads the texts of a path or of a query into their type, and gives the names of the fields of a type.

use serde::de::value::Error;
use serde::de::{DeserializeOwned, Deserializer, Error as _, Visitor};
use serde::forward_to_deserialize_any;
use url::form_urlencoded;

/// The value of `texts`, of a path or a query. A name that is no field of `T` does not count.
pub(crate) fn read_texts<T: DeserializeOwned>(
    texts: impl Iterator<Item = (impl AsRef<str>, impl AsRef<str>)>,
) -> Result<T, String> {
    let fields = fields_of::<T>();
    let texts = texts.filter(|(name, _)| fields.contains(&name.as_ref()));
    let query = form_urlencoded::Serializer::new(String::new()).extend_pairs(texts).finish();
    serde_urlencoded::from_str(&query).map_err(|error| error.to_string())
}

/// The names of the fields of the struct `T`. `()` has none.
///
/// # Panics
///
/// When `T` is another type.
pub(crate) fn fields_of<T: DeserializeOwned>() -> &'static [&'static str] {
    let mut fields = None;
    // It reads no value: it always ends with an error for a struct.
    let _ = T::deserialize(Names(&mut fields));
    fields.unwrap_or_else(|| panic!("{} is no struct and not ()", std::any::type_name::<T>()))
}

/// Keeps the names of the fields that a type asks for.
struct Names<'a>(&'a mut Option<&'static [&'static str]>);

impl<'de> Deserializer<'de> for Names<'_> {
    type Error = Error;

    fn deserialize_struct<V: Visitor<'de>>(
        self,
        _name: &'static str,
        fields: &'static [&'static str],
        _visitor: V,
    ) -> Result<V::Value, Error> {
        *self.0 = Some(fields);
        Err(Error::custom("only the names"))
    }

    fn deserialize_unit<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        *self.0 = Some(&[]);
        visitor.visit_unit()
    }

    fn deserialize_any<V: Visitor<'de>>(self, _visitor: V) -> Result<V::Value, Error> {
        Err(Error::custom("no struct"))
    }

    forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string bytes byte_buf option
        unit_struct newtype_struct seq tuple tuple_struct map enum identifier ignored_any
    }
}
