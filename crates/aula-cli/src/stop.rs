//! The end of `aula dev`: SIGINT (Ctrl-C) or SIGTERM.

use std::io;
use std::thread;

use signal_hook::consts::{SIGINT, SIGTERM};
use signal_hook::iterator::Signals;
use signal_hook::low_level::emulate_default_handler;

/// Calls `then` at the first signal from now on. The next one ends the program, as with no handler.
pub fn on_signal(then: Box<dyn FnOnce() + Send>) -> io::Result<()> {
    let mut signals = Signals::new([SIGINT, SIGTERM])?;
    thread::spawn(move || {
        let mut signals = signals.forever();
        if signals.next().is_some() {
            then();
        }
        for signal in signals {
            let _ = emulate_default_handler(signal);
        }
    });
    Ok(())
}
