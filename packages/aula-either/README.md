# aula-either

A failure that a caller handles is a value: `Either<E, A>`. `parseJson` gives one for a text that can be bad JSON, and `settled` for a promise that can fail. The [rules of the errors](../../AGENTS.md#errors) say when to use it.

The package imports nothing, so code with no video can use it. The errors that have a diagnostic of the engine (`fault`, `AulaError`) are in `aula-engine`.
