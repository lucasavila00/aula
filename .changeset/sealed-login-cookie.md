---
"@beff/aula-cli": patch
---

aula-cloud: the cookie `aula-login`, which keeps a sign-in of the web app until the person comes back from the sign-in provider (for example Keycloak), is encrypted. It works for that sign-in only, for 10 minutes. When the provider is down, a sign-in and **Sign out** answer 503 with "try again", not 500.
