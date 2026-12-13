---
"@beff/aula-cli": patch
---

The pinned voice files' conversion and the kept cue times are validated with Beff parsers (#1450): a malformed safetensors header or `config.json` of the raw release, and a kept cue entry of another shape from an earlier run, fail with one error built from the parser's paths and messages, instead of hand-written shape checks with silent defaults. A downloaded file's `Content-Length` is unchanged in effect: the header is optional in HTTP, so an absent or invalid length skips the length check, and the pinned SHA-256 still gates every accepted file.
