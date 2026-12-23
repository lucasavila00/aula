//! `Diagnostic::related` in JSON: `[{ "label", "location" }]`.

use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::Location;

#[derive(Serialize, Deserialize)]
struct Related<L, P> {
    label: L,
    location: P,
}

pub(crate) fn serialize<S: Serializer>(
    related: &[(String, Location)],
    to: S,
) -> Result<S::Ok, S::Error> {
    to.collect_seq(related.iter().map(|(label, location)| Related { label, location }))
}

pub(crate) fn deserialize<'de, D: Deserializer<'de>>(
    from: D,
) -> Result<Vec<(String, Location)>, D::Error> {
    let related = Vec::<Related<String, Location>>::deserialize(from)?;
    Ok(related.into_iter().map(|one| (one.label, one.location)).collect())
}
