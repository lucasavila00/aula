//! What the agent of a person reads after a push. The git + build server says it in the output of `git push`, and the
//! frontend server in the answers of its tools.

/// Why no build starts for the newest revision of an open draft: the revision has no person.
pub const NO_PERSON: &str = "The build waits: nobody has the email of the person who pushed. That person must sign in first";

/// The tool that gives the result of the build of the newest revision of the draft `branch`. `project` is the organization and
/// the address: `acme/finance`.
#[must_use]
pub fn call_draft(project: &str, branch: &str) -> String {
    format!("For the videos or the errors, call draft with {project} and {branch}.")
}
