//! Who did something, and where.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Who did something, and when. The page says what.
#[derive(Clone, JsonSchema, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DoneBy {
    /// The email of the person.
    pub person: String,
    /// ISO 8601.
    pub time: String,
}

/// Where a person did something: on a page (`web`), or through their agent with a tool (`mcp`).
#[derive(Clone, Copy, Deserialize, JsonSchema, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Platform {
    Web,
    Mcp,
}
