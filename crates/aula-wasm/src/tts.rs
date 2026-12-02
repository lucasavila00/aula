//! The `tts` interface: the narrator's inference engine (crates/aula-tts) as a resource. This
//! file only converts types; the engine has all the logic.

use std::cell::RefCell;

use aula_tts::{Engine, Options};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::tts::{
    Encoding, Guest, GuestTtsModel, SpeakOptions, TtsModel, TtsOutput,
};
use crate::{Component, err, run};

/// A loaded model.
pub(crate) struct TtsModelRes(RefCell<Engine>);

fn fail(e: aula_tts::Error) -> Diagnostic {
    err(e.to_string(), None)
}

/// Calls `f` with the engine's options for `o`.
fn with_options<T>(o: &SpeakOptions, f: impl FnOnce(&Options) -> T) -> T {
    f(&Options {
        stress: o.stress.as_deref(),
        voice: o.voice,
        speed: o.speed,
        pitch_shift: o.pitch_shift,
        pitch_range: o.pitch_range,
        seed: o.seed,
        durations: o.durations.as_deref(),
        noise: o.noise.as_deref(),
    })
}

impl Guest for Component {
    type TtsModel = TtsModelRes;
}

impl GuestTtsModel for TtsModelRes {
    fn load(weights: Vec<u8>) -> Result<TtsModel, Diagnostic> {
        run(|| {
            let engine = Engine::new(&weights).map_err(fail)?;
            Ok(TtsModel::new(TtsModelRes(RefCell::new(engine))))
        })
    }
    fn kind(&self) -> String {
        self.0.borrow().kind().name().to_string()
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
        run(|| with_options(&options, |o| self.0.borrow_mut().durations(&tokens, o)).map_err(fail))
    }
    fn encode(&self, tokens: Vec<u32>, options: SpeakOptions) -> Result<Encoding, Diagnostic> {
        run(|| {
            let e =
                with_options(&options, |o| self.0.borrow_mut().encode(&tokens, o)).map_err(fail)?;
            Ok(Encoding { encoder: e.encoder, logits: e.logits })
        })
    }
}
