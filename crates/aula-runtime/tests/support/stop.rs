//! The end of a run from another thread.

use std::thread;
use std::time::Duration;

use aula_runtime::RunStop;

/// A stop that comes after `time`.
pub fn stop_after(time: Duration) -> RunStop {
    let stop = RunStop::default();
    let later = stop.clone();
    thread::spawn(move || {
        thread::sleep(time);
        later.stop();
    });
    stop
}
