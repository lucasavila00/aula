# aula-daemon-contract

<!-- cargo-rdme start -->

What the `aula` command and the aula daemon must know of each other: their messages, the place of the socket, and the
build id of a program.

The daemon is one aula process that stays open in the background. The `aula` command is its client: it sends its
arguments, writes the output that comes back, and ends with the exit code of the answer.

### The messages

One connection is one request. A message is JSON after its length: 4 bytes, little endian (`write` and `read`).

| The client sends | The daemon answers |
| --- | --- |
| `Request::Run` | `Answer::Started`, then `Answer::Out` for each text of the command and `Answer::Step` for each step of `aula build-cloud`, then `Answer::End` |
| `Request::Run`, after the program file of the daemon was replaced, or with another `Run::max_memory` than that of the daemon | `Answer::OtherDaemon`: the client connects again, and gets a new daemon |
| `Request::Run`, when the client does not see the files of the daemon | `Answer::OtherSystem` |
| `Request::Status` | `Answer::Status` |
| `Request::Stop` | `Answer::Stopping`. The connection closes when the daemon ends. |

No message stops one command. When the connection of a command closes, the daemon stops the command. So Ctrl+C, a kill
and a closed terminal are one case. When the daemon ends, its connections close with no `End`. With no `Started` before,
the daemon ran nothing, and the client connects again.

### The place

Each user has one folder for the sockets (`Place::make_folder`). The name of a socket has the build id of its program
(`build_id`, `Place::of`). So a client and its daemon are always the same build, and a message has no version.

<!-- cargo-rdme end -->
