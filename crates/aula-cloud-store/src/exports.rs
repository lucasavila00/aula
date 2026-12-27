//! The MP4 files of the videos: what the two servers know of a row of `exports`. `docs/contracts/stored-data.md` has the table.

use uuid::Uuid;

/// The id of the request for a file: a UUID. It is also the name of the file.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct ExportId(String);

impl ExportId {
    /// A new id.
    #[expect(clippy::new_without_default, reason = "each id is another one")]
    pub fn new() -> Self {
        Self(Uuid::new_v4().to_string())
    }

    /// The id as the database, the links and the agents have it.
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The key of the file in the bucket. `docs/cloud/install.md` tells the bucket to delete the files of the folder.
    pub fn file(&self) -> String {
        format!("exports/{}.mp4", self.0)
    }
}
