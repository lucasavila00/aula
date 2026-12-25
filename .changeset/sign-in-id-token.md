---
"@beff/aula-cli": patch
---

The sign-in of aula-cloud reads the ID token of the OIDC issuer, and not the access token. The client of the library `openidconnect` makes the sign-in URL (with a nonce), changes the code for the tokens and checks the ID token.

The client of the app at the issuer needs no audience: in Keycloak, no mapper. The app asks for the scope `email` too, and the ID token must have the claim `email`. A new ID token of the hourly question to the issuer updates the email of the person.
