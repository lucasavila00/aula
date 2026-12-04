//! Prebuilds `gb_gold.bin`, `gb_silver.bin`, and `symbols.bin` into zero-copy binary tables at
//! compile time.

use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::Path;

use serde_json::Value;

const BLOCK_SIZE: usize = 32;

enum Entry {
    Plain(String),
    Tagged(BTreeMap<String, Option<String>>),
}

fn build_front_dict(json_path: &Path, out_path: &Path) {
    let json = fs::read_to_string(json_path).expect("read dictionary json");
    let value: Value = serde_json::from_str(&json).expect("parse dictionary json");
    let object = value.as_object().expect("dictionary object");

    let mut raw: BTreeMap<String, Entry> = BTreeMap::new();
    for (k, v) in object {
        let entry = match v {
            Value::String(s) => Entry::Plain(s.clone()),
            Value::Object(tags) => {
                let mut m = BTreeMap::new();
                for (tk, tv) in tags {
                    m.insert(tk.clone(), tv.as_str().map(str::to_string));
                }
                assert!(m.contains_key("DEFAULT"), "dictionary `{k}` has no DEFAULT");
                Entry::Tagged(m)
            }
            _ => panic!("unexpected value in dictionary for `{k}`"),
        };
        raw.insert(k.clone(), entry);
    }

    let mut blocks = Vec::new();
    let mut block_offs = Vec::new();
    let entries: Vec<(&String, &Entry)> = raw.iter().collect();
    for chunk in entries.chunks(BLOCK_SIZE) {
        block_offs.push(u32::try_from(blocks.len()).expect("blocks fit in u32"));
        blocks.push(u8::try_from(chunk.len()).expect("block count fits in u8"));
        let mut prev: &[u8] = b"";
        for (i, (k, v)) in chunk.iter().enumerate() {
            let kb = k.as_bytes();
            assert!(kb.len() <= 128, "key `{k}` exceeds 128 bytes");
            let lcp = if i == 0 {
                0
            } else {
                prev.iter().zip(kb).take_while(|(a, b)| a == b).count().min(255)
            };
            let suf = &kb[lcp..];
            blocks.push(u8::try_from(lcp).expect("lcp fits in u8"));
            blocks.push(u8::try_from(suf.len()).expect("suf len fits in u8"));
            blocks.extend_from_slice(suf);
            match v {
                Entry::Plain(s) => {
                    assert!(s.len() < 128, "phonemes exceed 127 bytes for `{k}`");
                    blocks.push(s.len() as u8);
                    blocks.extend_from_slice(s.as_bytes());
                }
                Entry::Tagged(m) => {
                    assert!(m.len() < 128, "tag count exceeds 127 for `{k}`");
                    blocks.push(0x80 | (m.len() as u8));
                    for (tk, tv) in m {
                        blocks.push(u8::try_from(tk.len()).expect("tag len fits in u8"));
                        blocks.extend_from_slice(tk.as_bytes());
                        match tv {
                            None => blocks.push(0),
                            Some(vs) => {
                                assert!(vs.len() < 255, "tag val exceeds 254 bytes");
                                blocks.push((vs.len() + 1) as u8);
                                blocks.extend_from_slice(vs.as_bytes());
                            }
                        }
                    }
                }
            }
            prev = kb;
        }
    }

    let mut out = Vec::with_capacity(4 + block_offs.len() * 4 + blocks.len());
    out.extend_from_slice(&(block_offs.len() as u32).to_le_bytes());
    for o in block_offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&blocks);
    fs::write(out_path, out).expect("write binary dictionary");
}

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
    for f in ["gb_gold.json", "gb_silver.json", "symbols.txt"] {
        println!("cargo:rerun-if-changed=data/{f}");
    }
    build_front_dict(&data_dir.join("gb_gold.json"), &out_dir.join("gb_gold.bin"));
    build_front_dict(&data_dir.join("gb_silver.json"), &out_dir.join("gb_silver.bin"));
    build_symbols_bin(&data_dir.join("symbols.txt"), &out_dir.join("symbols.bin"));
}
