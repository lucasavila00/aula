//! The `music` interface: the takes of a bed (`aula_site::stems`). This file only converts types.

use aula_site::stems;

use crate::Component;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::music::{BedPick, Guest};
use crate::bindings::exports::aula::engine::site::PinnedFile;

impl Guest for Component {
    fn pick_bed(track_id: String, seed: String) -> Result<BedPick, Diagnostic> {
        let stems::Pick { name, files } = stems::pick(&track_id, &seed)
            .map_err(|message| crate::convert::err_code(message, None, "music-error"))?;
        let file = |file: aula_contract::PinnedFile| PinnedFile {
            host: file.host,
            name: file.name,
            bytes: file.bytes,
            sha256: file.sha256,
        };
        Ok(BedPick { name, files: files.into_iter().map(file).collect() })
    }
}
