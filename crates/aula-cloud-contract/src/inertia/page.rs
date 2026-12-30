//! The page object of the protocol.

use std::collections::BTreeMap;

use serde::ser::{Serialize, Serializer};
use serde_json::Value;

/// The props of one page component.
pub trait Props: Serialize {
    /// The name of the component that the client renders with these props.
    const COMPONENT: &'static str;

    /// The prop that the client keeps while its key stays the same. An answer to a client that has the key leaves the
    /// prop out, and the handler asks [`Request::keeps`](crate::inertia::Request::keeps) before it makes the value.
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

/// The fields of an object.
pub(crate) type Fields = BTreeMap<String, Value>;

/// The fields of `value`. `()` has none.
pub(crate) fn fields(value: &impl Serialize) -> serde_json::Result<Fields> {
    let value = serde_json::to_value(value)?;
    Ok(serde_json::from_value::<Option<Fields>>(value)?.unwrap_or_default())
}

/// The page of an answer.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PageObject<'a> {
    pub(crate) component: &'a str,
    pub(crate) props: Fields,
    pub(crate) url: &'a str,
    pub(crate) version: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) once_props: Option<Once>,
}
