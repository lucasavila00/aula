//! `build-id <program>` prints the build id of a program file, for Linux or macOS. It fails when the file has none:
//! `packages/dev-scripts/pack-program.sh` checks each program of a release with it.

use std::path::Path;
use std::{env, io};

use aula_daemon_contract::build_id;

fn main() -> io::Result<()> {
    let program = env::args_os().nth(1).ok_or_else(|| io::Error::other("give a program file"))?;
    println!("{}", build_id(Path::new(&program))?);
    Ok(())
}
