//! Dumps the syntax set of m.Code into `OUT_DIR/syntaxes.packdump`: the grammars in
//! `syntaxes/` (TypeScript, JavaScript, JSON, Rust, Python, Bash and the grammars that they
//! embed) and plain text. Only these ship in the engine (syntaxes/NOTICE.txt).

use syntect::parsing::SyntaxSetBuilder;

fn main() {
    println!("cargo::rerun-if-changed=syntaxes");
    let mut builder = SyntaxSetBuilder::new();
    builder.add_plain_text_syntax();
    builder.add_from_folder("syntaxes", true).expect("the grammars in syntaxes/");
    let set = builder.build();
    let out = std::path::Path::new(&std::env::var("OUT_DIR").expect("OUT_DIR"))
        .join("syntaxes.packdump");
    syntect::dumps::dump_to_file(&set, out).expect("the syntax dump");
}
