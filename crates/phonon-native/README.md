# phonon-native

<!-- cargo-rdme start -->

The speech server of aula: the Phonon voices on a Linux x86-64 CPU.

The server of aula-cloud sends a sentence and a voice, and gets the audio. So a company can run the
voices on its own CPU, with no speech API.

The server has its own binary, and no other crate uses it: the aula program also runs where this
server does not. **It has no authentication: run it in a private network.**

### Run it

```sh
phonon-native 0.0.0.0:8080 /data/voices
```

| Argument | Meaning |
| --- | --- |
| `<address>` | The IP address and the port. With the port 0, the system selects one. |
| `<folder>` | The files of the models and of the voices. A file is at `<sha256>/<name>`. |

When it starts, the server checks the SHA-256 of each file, and downloads the files that the folder
does not have from [aula's host](../../docs/adr/38-asset-host.md) (230 MB for all). Then it loads
each model one time, and prints `listening on http://<address>`.

### The requests

```sh
curl 'http://localhost:8080/speech?voice=phonon/hugh&language=en' \
  --data-raw 'The derivative is the slope of the curve.' -o speech.wav
```

| Request | Answer |
| --- | --- |
| `POST /speech?voice=<id>&language=<language>` | `200` and `audio/wav`: 24 kHz, mono, 16-bit PCM. |
| `GET /health` | `200` and `ok`: the voices are loaded. |

| Input | Meaning |
| --- | --- |
| `<id>` | A Phonon voice of [the voices of aula](../aula-site/src/voices.rs), for example `phonon/hugh`. |
| `<language>` | The language of the voice: `en`, `pt-BR` or `es`. |
| The body | One sentence, as UTF-8 text of 2,000 bytes or less. |

Incorrect input gets a `4xx` status and a message of one line. The settings of the model and its seed
are fixed, and the same as in the player. So a sentence gives the same audio each time.

### The CPU

- One sentence uses one thread. The server speaks one sentence for each thread of the CPU at the same
  time, or fewer when the container has a CPU limit. The other requests wait, first in, first out.
- The CPU must have AVX2 (the level x86-64-v3). If not, the server stops with a message. The q8 kernels
  of the runtime are for AVX2 only: the server does not use AVX-512 or VNNI.

### Licenses

The runtime ([`ptts`](https://crates.io/crates/ptts) and [`xn`](https://crates.io/crates/xn)) has the MIT
or Apache-2.0 license. The English model has the Apache-2.0 license. **The Spanish and Portuguese models
have the CC BY-NC 4.0 license: no commercial use.**

### Build and test it

```sh
cargo build --release -p phonon-native --target x86_64-unknown-linux-musl \
  --config crates/phonon-native/x86-64-v3.toml
pnpm test phonon-native
```

The result is one static file. `x86-64-v3.toml` has the flags of the compiler that only this crate gets:
the runtime selects its kernels when it is compiled. A build without them does not start.

<!-- cargo-rdme end -->
