# ADR 19: A capability is I/O

A reader sees at the entry what a program can do.

- **A capability is I/O**, and the entry chooses how it is done. The entry makes the bag of the capabilities one time, with one `Capabilities.create`.
- **Each other value is a plain function of the bag**, for example the engine and the narrator. Plain data, such as the language, is a parameter.
- **A value of the run stays in `runStorage`**, the memory of one run, with [`once`](../../packages/aula-engine/src/run-storage.ts). Its function has the name `get<Name>Memoized`. The key has the name and each argument, for example `voice:pt-BR`.
- A value that closes before the end of the run is in a local [`Lazy.scope`](../../packages/aula-engine/src/lazy.ts). A scope is never in a bag.
- **A test replaces only I/O**, never a value that is built from it.

The one exception is [the synchronous authoring API](08-sync-moves.md), which reads the engine from the open run.
