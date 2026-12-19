---
"@beff/aula-cloud": patch
---

A build Container now stops with SIGTERM before it is destroyed, so a successful build ends with exit code 0 in the Cloudflare dashboard. A Container that does not exit within 5 s is destroyed, and a failed build keeps its error code.
