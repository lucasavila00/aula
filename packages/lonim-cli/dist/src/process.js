// Child processes run to completion, with their output captured.
/** Runs `command` with `args`; rejects only when it cannot start (with `cannot run <command>`). */
export function run(capabilities, command, args, options = {}) {
    return new Promise((resolve, reject) => {
        const child = capabilities.spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("error", (e) => {
            reject(new Error(`cannot run ${command}: ${e.message}`));
        });
        child.on("close", (code, signal) => {
            resolve({ code, signal, stdout, stderr });
        });
    });
}
/** `exit status: N` or `signal: S`, as Rust prints an exit status. */
export function status(ran) {
    return ran.signal ? `signal: ${ran.signal}` : `exit status: ${String(ran.code)}`;
}
