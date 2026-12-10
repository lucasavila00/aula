---
"@beff/aula-cli": patch
---

`aula preview` draws its pictures about 3.5 s faster for a chapter of 88 s (#1170): the PNG files are encoded with fdeflate (`png::Compression::Fast`), a contact sheet tiles the pictures that the renderer drew instead of decoding their PNG files again, and each contact sheet is one task of the worker pool, so the idle workers draw too. The pixels of every still and sheet are the same; the PNG files are about 2× bigger.
