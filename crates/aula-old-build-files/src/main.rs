//! Deletes the old build files of this repository (see the crate).

use std::io;
use std::path::Path;

use aula_old_build_files::delete_old_build_files;

fn main() -> io::Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    match delete_old_build_files(&root)? {
        Some(count) => println!("{count} old folders deleted from target/"),
        None => println!("a Cargo command builds at the same time: nothing deleted from target/"),
    }
    Ok(())
}
