---
"@beff/aula-cli": patch
---

aula-cloud: the servers no longer have code in the form of their old platforms (Cloudflare Workers, Node and JavaScript).

**Before:** the servers repeated the logo and the contacts of a client that registers, and gave fewer scopes to a client that asked for fewer. The id of a site was in base32, and a publish of a first version sent the text `none`.

**Now:** a client that registers gives its name, its redirect URIs and how it proves who it is. A token always has the scope that the person allowed. The id of a site is a SHA-256 in hexadecimal. A push with a file above 50 MB gets "has more than 50 MB", with no size of the file.

An install that has data needs new names in `databaseUrl` and `repositoriesFolderName`, because the result of a build now has whole milliseconds.
