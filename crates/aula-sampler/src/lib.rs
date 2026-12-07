//! The sampler of aula's scene as a small core WebAssembly module, with no component model and
//! no imports. The render worker of the web app loads it, gives it the bytes of each scene, and
//! reads the draw commands of a frame from its memory. The export runs the same sampler in the
//! renderer component, so the web app and the export draw the same commands.
//!
//! The exports, in the order of use:
//!
//! - `stage(len) -> ptr`: the place in memory where the caller writes the `len` bytes of a scene.
//! - `load() -> handle`: the sampler of the staged scene. A negative handle is an error: the
//!   bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
//! - `frame(handle, k) -> words`: samples frame `k`. Its commands are `words` `u32` at
//!   `commands_ptr(handle)`; the outlines between keys are `geometry_len(handle)` words at
//!   `geometry_ptr(handle)`.
//! - `release(handle)`: frees the sampler.
//!
//! The pointers are byte addresses in the module's memory. The memory can grow only in `stage`
//! and `load`: after them, the caller makes its views of the memory again.
//!
//! The functions are safe Rust. Only the names of the exports need `no_mangle`, which the
//! workspace lint `unsafe_code` counts as unsafe.
#![allow(unsafe_code)]

use std::cell::RefCell;

use aula_scene::Sampler;

/// The samplers, by handle, and the staged scene.
#[derive(Default)]
struct State {
    samplers: Vec<Option<Sampler>>,
    staged: Vec<u8>,
    error: String,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|s| f(&mut s.borrow_mut()))
}

/// The address of `len` bytes where the caller writes a scene for [`load`].
#[unsafe(no_mangle)]
pub extern "C" fn stage(len: u32) -> u32 {
    with(|s| {
        s.staged = vec![0; len as usize];
        s.staged.as_ptr() as usize as u32
    })
}

/// The handle of a sampler of the staged scene, or -1 if it is not a scene of this build.
#[unsafe(no_mangle)]
pub extern "C" fn load() -> i32 {
    with(|s| {
        let bytes = std::mem::take(&mut s.staged);
        match Sampler::new(bytes) {
            Ok(sampler) => {
                let free = s.samplers.iter().position(Option::is_none);
                let handle = free.unwrap_or(s.samplers.len());
                if handle == s.samplers.len() {
                    s.samplers.push(None);
                }
                s.samplers[handle] = Some(sampler);
                handle as i32
            }
            Err(error) => {
                s.error = error;
                -1
            }
        }
    })
}

/// The address of the message of the last error of [`load`].
#[unsafe(no_mangle)]
pub extern "C" fn error_ptr() -> u32 {
    with(|s| s.error.as_ptr() as usize as u32)
}

/// The length in bytes of the message of the last error of [`load`].
#[unsafe(no_mangle)]
pub extern "C" fn error_len() -> u32 {
    with(|s| s.error.len() as u32)
}

/// Frees the sampler `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn release(handle: u32) {
    with(|s| {
        if let Some(slot) = s.samplers.get_mut(handle as usize) {
            *slot = None;
        }
    })
}

fn sampler<T>(handle: u32, f: impl FnOnce(&mut Sampler) -> T) -> T {
    with(|s| f(s.samplers[handle as usize].as_mut().expect("a loaded sampler")))
}

/// Samples frame `k` of the scene `handle`: the number of words of its commands.
#[unsafe(no_mangle)]
pub extern "C" fn frame(handle: u32, k: u32) -> u32 {
    sampler(handle, |s| s.frame(k).commands.len() as u32)
}

/// The address of the commands of the last frame of `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn commands_ptr(handle: u32) -> u32 {
    sampler(handle, |s| s.last().commands.as_ptr() as usize as u32)
}

/// The address of the outlines between keys of the last frame of `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn geometry_ptr(handle: u32) -> u32 {
    sampler(handle, |s| s.last().geometry.as_ptr() as usize as u32)
}

/// The number of words of the outlines between keys of the last frame of `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn geometry_len(handle: u32) -> u32 {
    sampler(handle, |s| s.last().geometry.len() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene() -> Vec<u8> {
        use aula_core::Color;
        use aula_core::shapes::rectangle;
        let mut r = aula_scene::Recording::default();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            rect.shift([0.5, 0.0]);
            r.frame(std::slice::from_ref(&rect));
        }
        r.scene([0.0; 3]).to_bytes()
    }

    #[test]
    fn a_staged_scene_loads_and_gives_the_commands_of_the_sampler() {
        let bytes = scene();
        let at = stage(bytes.len() as u32);
        with(|s| {
            assert_eq!(s.staged.as_ptr() as usize as u32, at);
            s.staged.copy_from_slice(&bytes);
        });
        let handle = load();
        assert!(handle >= 0);
        let words = frame(handle as u32, 1);
        let mut direct = Sampler::new(bytes).unwrap();
        assert_eq!(direct.frame(1).commands.len() as u32, words);
        let same = sampler(handle as u32, |s| s.last().commands == direct.last().commands);
        assert!(same);
        release(handle as u32);
        // The freed handle is used again.
        stage(scene().len() as u32);
        with(|s| s.staged.copy_from_slice(&scene()));
        assert_eq!(load(), handle);
    }

    #[test]
    fn bytes_that_are_not_a_scene_give_an_error() {
        stage(8);
        assert_eq!(load(), -1);
        assert!(error_len() > 0);
    }
}
