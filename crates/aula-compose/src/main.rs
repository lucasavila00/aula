//! A build tool that joins two WebAssembly components into one. The engine component imports
//! eSpeak NG, and the eSpeak NG component exports it: this tool plugs the second into the first, as
//! `wac plug` does, with the same library.
//!
//! It is a separate crate because it runs on the build machine, not in aula. The engine build
//! calls it through cargo, so a checkout needs no other tool to build the engine.

use std::process::ExitCode;

use wac_graph::{CompositionGraph, EncodeOptions, plug, types::Package};

fn compose(socket: &str, plug_path: &str, out: &str) -> Result<(), String> {
    let mut graph = CompositionGraph::new();
    let mut register = |name: &str, path: &str| {
        let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
        let package = Package::from_bytes(name, None, bytes, graph.types_mut())
            .map_err(|e| format!("{path}: {e:#}"))?;
        graph.register_package(package).map_err(|e| format!("{path}: {e:#}"))
    };
    let socket_id = register("aula:socket", socket)?;
    let plug_id = register("aula:plug", plug_path)?;
    plug(&mut graph, vec![plug_id], socket_id).map_err(|e| format!("{e:#}"))?;
    let bytes = graph.encode(EncodeOptions::default()).map_err(|e| format!("{e:#}"))?;
    std::fs::write(out, bytes).map_err(|e| format!("{out}: {e}"))
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [socket, plug_path, out] = args.as_slice() else {
        eprintln!("usage: aula-compose <socket.wasm> <plug.wasm> <out.wasm>");
        return ExitCode::FAILURE;
    };
    match compose(socket, plug_path, out) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("aula-compose: {e}");
            ExitCode::FAILURE
        }
    }
}
