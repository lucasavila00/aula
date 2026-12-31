//! The JSON files in the bucket: the report of a run, the site of a build, and for each video what it says and what plays it.
//! `docs/contracts/stored-data.md` has each one. `aula build-cloud` writes the last two, so `aula-contract` has their types. The
//! type of a site is in `aula_cloud_rules::sites`, with what a site changes from another one.
//!
//! The name of a file is the SHA-256 of its bytes, so a file never changes. The rows and the other files name it. The git +
//! build server writes them, and the frontend server reads them.

use aula_contract::{FILES, Finding};
use serde::{Deserialize, Serialize};

use crate::Failure;
use crate::bucket::Bucket;
use crate::log::plain;

/// The folder of the reports: a [`RunReport`] for each file.
pub const REPORTS: &str = "reports";
/// The folder of the sites: a `SiteFile` of `aula_cloud_rules::sites` for each file.
pub const SITES: &str = "sites";

/// `reports/<hash>`: why a run did not pass, the warnings of a build, and the time of each step that ran.
#[derive(Debug, Deserialize, Serialize)]
pub struct RunReport {
    /// Why the run did not pass: the errors of the check of a build, or one error with the text of the step that ended the run.
    /// A run that passed has none.
    pub errors: Vec<Finding>,
    /// `warnings` of `build.json`. It is empty when the run has none.
    pub warnings: Vec<Finding>,
    /// The steps that ran, in order.
    pub steps: Vec<StepTime>,
}

/// The time of one step of a run.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct StepTime {
    /// The name of the step: `npm ci`.
    pub step: String,
    /// Its time in milliseconds.
    pub ms: u64,
}

impl RunReport {
    /// The first line of its first error: the column `error` of `runs`.
    pub fn first_line(&self) -> Option<String> {
        let error = self.errors.first()?.to_string();
        error.lines().next().map(plain)
    }

    /// Writes the file, and gives its hash. The part that ends a run calls it before it writes the row.
    ///
    /// # Errors
    ///
    /// The bucket does not take it.
    pub async fn keep(&self, bucket: &Bucket) -> Result<String, Failure> {
        bucket.keep(REPORTS, serde_json::to_vec(self)?).await
    }
}

/// The key of the file `name` of a video.
pub fn file_key(name: &str) -> String {
    format!("{FILES}/{name}")
}
