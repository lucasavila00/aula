// The R2 of aula-cloud is immutable (ADR 33): the Worker writes each key one time, and never
// deletes one. Each put of the Worker has the options of `ifAbsent`.

/** The put options that write a key only when R2 does not have it (`If-None-Match: *`). R2 keeps
 * the first object and the put gives null when the key is there: for content that is the same
 * each time (a site, a player), the same object; for content that is not (a build with its step
 * times, a cue of an AI model), the first write wins. */
export const ifAbsent = (): { readonly onlyIf: Headers } => ({ onlyIf: new Headers({ "If-None-Match": "*" }) });
