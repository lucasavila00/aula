//! Prebuilds `symbols.bin` from `data/symbols.txt` at compile time.

use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::Path;

fn build_symbols_bin(txt_path: &Path, out_path: &Path) {
    let txt = fs::read_to_string(txt_path).expect("read symbols.txt");
    let mut entries: BTreeMap<&str, u32> = BTreeMap::new();
    for (i, s) in txt.lines().enumerate() {
        entries.insert(s, u32::try_from(i).expect("symbol index fits in u32"));
    }
    let mut buf = Vec::new();
    let mut offs = Vec::with_capacity(entries.len() + 1);
    for (s, id) in &entries {
        offs.push(buf.len() as u32);
        buf.extend_from_slice(&id.to_le_bytes());
        buf.extend_from_slice(s.as_bytes());
    }
    offs.push(buf.len() as u32);
    let mut out = Vec::with_capacity(4 + offs.len() * 4 + buf.len());
    out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for o in offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&buf);
    fs::write(out_path, out).expect("write symbols.bin");
}

fn main() {
    let data_dir = Path::new("data");
    let out_dir = Path::new(&env::var("OUT_DIR").unwrap()).to_path_buf();
    println!("cargo:rerun-if-changed=data/symbols.txt");
    build_symbols_bin(&data_dir.join("symbols.txt"), &out_dir.join("symbols.bin"));
}
