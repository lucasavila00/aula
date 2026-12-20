---
"@beff/aula-cloud": patch
"@beff/aula-cli": patch
---

The aula-cloud Worker does not load the whole engine of aula. It loads a small cloud component that has only what the Worker needs: the diff of two snapshots and the origin of aula's host. The Worker upload is about 2.7 MB in place of about 21 MB (0.6 MB in place of 5.9 MB with gzip). The JSON of `aula diff` has the same fields; its keys are now in alphabetical order.
