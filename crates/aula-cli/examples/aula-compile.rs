//! `aula-compile <file.js>...`: compiles each JavaScript module of the program with its V8, and writes the code to
//! `<file.js>.code`. The build of the program runs it (`packages/aula-cli/scripts/build-aula.ts`).

use std::error::Error;
use std::{env, fs};

fn main() -> Result<(), Box<dyn Error>> {
    for file in env::args().skip(1) {
        let code = aula_runtime::compile(&fs::read_to_string(&file)?)?;
        fs::write(format!("{file}.code"), code)?;
    }
    Ok(())
}
