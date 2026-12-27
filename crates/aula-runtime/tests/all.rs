//! All the tests of this folder, in one program. Each test program contains V8 (200 MB), and each change of the crate links it
//! again. A new file of tests needs a line here: Cargo looks for no other file.

#[path = "support/empty.rs"]
mod empty;
mod files;
mod isolate;
mod isolates;
mod kept;
mod load;
mod network;
#[path = "support/opened.rs"]
mod opened;
#[path = "support/project.rs"]
mod project;
#[path = "support/runs.rs"]
mod runs;
#[path = "support/seen.rs"]
mod seen;
#[path = "support/steps.rs"]
mod steps;
#[path = "support/stop.rs"]
mod stop;
mod support;
#[path = "support/tls.rs"]
mod tls;
mod types;
mod update;
