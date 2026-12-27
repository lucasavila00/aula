//! What the pages and the tools show of the end of a build: its errors and its warnings.

use std::cmp::Reverse;
use std::collections::BTreeMap;

use aula_cloud_contract::{BuildState, Page, WarningCount};
use aula_cloud_store::records::Build;
use aula_cloud_store::stored::BuildResult;
use aula_contract::Finding;

use crate::paging::page;

/// The page at `cursor` of the warnings that have this video and this rule: `None` keeps each one.
pub fn warnings(
    warnings: &[Finding],
    video: Option<&str>,
    rule: Option<&str>,
    cursor: Option<&str>,
    size: usize,
) -> Result<Page<Finding>, String> {
    let kept = warnings.iter().filter(|one| {
        (video.is_none() || one.video.as_deref() == video)
            && (rule.is_none() || one.rule.as_deref() == rule)
    });
    page(cursor, size, kept.clone().count(), |range| {
        kept.skip(range.start).take(range.len()).cloned().collect()
    })
}

/// How many warnings have each video and rule, most first.
pub fn summary_of(warnings: &[Finding]) -> Vec<WarningCount> {
    let mut counts = BTreeMap::new();
    for Finding { video, rule, .. } in warnings {
        *counts.entry((video, rule)).or_default() += 1;
    }
    let mut summary: Vec<_> = counts
        .into_iter()
        .map(|((video, rule), count)| WarningCount {
            video: video.clone(),
            rule: rule.clone(),
            count,
        })
        .collect();
    summary.sort_by_key(|one| Reverse(one.count));
    summary
}

/// Why the build with the result `result` has no site. A build that did not end has no error.
pub fn errors(result: Option<&BuildResult>) -> &[Finding] {
    result.map_or(&[], |result| &result.errors)
}

/// Whether the pages offer Retry for a commit whose newest build is `newest`: the build ended, and did not pass.
pub fn retries(newest: &Build) -> bool {
    matches!(newest.state, BuildState::Failed | BuildState::Stopped | BuildState::Refused)
}

#[cfg(test)]
pub mod tests;
