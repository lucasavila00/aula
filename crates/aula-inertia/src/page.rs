//! The page object of the protocol. The keys of its JSON keep the order of the type.

use std::collections::BTreeMap;
use std::fmt;

use serde::de::{Deserialize, Deserializer, MapAccess, Visitor};
use serde::ser::{Serialize, Serializer};
use serde_json::value::RawValue;

/// The props of one page component.
pub trait Props: Serialize {
    /// The name of the component that the client renders with these props.
    const COMPONENT: &'static str;

    /// The prop that the client keeps while its key stays the same. An answer to a client that has the key leaves the
    /// prop out, and the handler asks [`Request::keeps`](crate::Request::keeps) before it makes the value.
    fn once(&self) -> Option<Once> {
        None
    }
}

/// A prop that the client keeps (a "once prop" of Inertia).
pub struct Once {
    /// The name of the prop.
    pub prop: &'static str,
    /// It names the value: another value has another key. It has no comma.
    pub key: String,
}

impl Serialize for Once {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_map([(&self.key, BTreeMap::from([("prop", self.prop)]))])
    }
}

/// The fields of an object, in the order of its type.
#[derive(Default)]
pub(crate) struct Fields(pub(crate) Vec<(String, Box<RawValue>)>);

/// The fields of `value`. `()` has none.
pub(crate) fn fields(value: &impl Serialize) -> serde_json::Result<Fields> {
    let json = serde_json::to_vec(value)?;
    Ok(serde_json::from_slice::<Option<Fields>>(&json)?.unwrap_or_default())
}

impl<'de> Deserialize<'de> for Fields {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct InOrder;
        impl<'de> Visitor<'de> for InOrder {
            type Value = Fields;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("an object")
            }
            fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Fields, M::Error> {
                let mut fields = Vec::new();
                while let Some(field) = map.next_entry()? {
                    fields.push(field);
                }
                Ok(Fields(fields))
            }
        }
        deserializer.deserialize_map(InOrder)
    }
}

impl Serialize for Fields {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_map(self.0.iter().map(|(name, value)| (name, value)))
    }
}

/// The page of an answer.
#[derive(serde::Serialize)]
pub(crate) struct PageObject<'a> {
    pub(crate) component: &'a str,
    pub(crate) props: Fields,
    pub(crate) url: &'a str,
    pub(crate) version: &'a str,
    pub(crate) flash: NoFields,
    #[serde(rename = "rescuedProps")]
    pub(crate) rescued_props: [(); 0],
    #[serde(rename = "onceProps", skip_serializing_if = "Option::is_none")]
    pub(crate) once: Option<Once>,
}

/// `{}`.
#[derive(serde::Serialize)]
pub(crate) struct NoFields {}
