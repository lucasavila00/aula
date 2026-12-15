//! The `tts` interface: the narrator's inference engine (crates/aula-voice-tts) as a resource. This
//! file only converts types; the engine has all the logic.

use std::cell::RefCell;

use aula_voice_tts::{Engine, Options};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::tts::{
    Encoding, Guest, GuestTtsModel, SpeakOptions, TtsModel, TtsOutput,
};
use crate::{Component, run};

/// A loaded model.
pub(crate) struct TtsModelRes(RefCell<Engine>);

fn fail(e: aula_voice_tts::Error) -> Diagnostic {
    crate::convert::err_code(e.to_string(), None, "tts-error")
}

/// Calls `f` with the engine's options for `o`.
fn with_options<T>(o: &SpeakOptions, f: impl FnOnce(&Options) -> T) -> T {
    f(&Options { voice: o.voice, durations: o.durations.as_deref() })
}

impl Guest for Component {
    type TtsModel = TtsModelRes;

    fn warp(
        reference: Vec<f32>,
        target: Vec<f32>,
        marks: Vec<u32>,
        anchors: Vec<(u32, u32)>,
    ) -> Result<Vec<u32>, Diagnostic> {
        run(|| {
            aula_voice_tts::warp(&reference, &target, &marks, &anchors)
                .map_err(|e| crate::convert::err_code(e.0, None, "warp-error"))
        })
    }
}

impl GuestTtsModel for TtsModelRes {
    fn load(weights: Vec<u8>) -> Result<TtsModel, Diagnostic> {
        run(|| {
            let engine = Engine::new(&weights).map_err(fail)?;
            Ok(TtsModel::new(TtsModelRes(RefCell::new(engine))))
        })
    }
    fn hop(&self) -> u32 {
        self.0.borrow().hop() as u32
    }
    fn parity(&self) -> bool {
        self.0.borrow().parity()
    }
    fn set_parity(&self, parity: bool) {
        self.0.borrow_mut().set_parity(parity);
    }
    fn memory_bytes(&self) -> u64 {
        self.0.borrow().memory_bytes() as u64
    }
    fn speak(&self, tokens: Vec<u32>, options: SpeakOptions) -> Result<TtsOutput, Diagnostic> {
        run(|| {
            let s =
                with_options(&options, |o| self.0.borrow_mut().speak(&tokens, o)).map_err(fail)?;
            Ok(TtsOutput { audio: s.audio, durations: s.durations })
        })
    }
    fn durations(&self, tokens: Vec<u32>, options: SpeakOptions) -> Result<Vec<u32>, Diagnostic> {
        run(|| {
            with_options(&options, |o| {
                self.0.borrow_mut().durations(&tokens, o).map(|d| d.to_vec())
            })
            .map_err(fail)
        })
    }
    fn encode(&self, tokens: Vec<u32>, options: SpeakOptions) -> Result<Encoding, Diagnostic> {
        run(|| {
            let e =
                with_options(&options, |o| self.0.borrow_mut().encode(&tokens, o)).map_err(fail)?;
            Ok(Encoding { encoder: e.encoder, logits: e.logits })
        })
    }
}
