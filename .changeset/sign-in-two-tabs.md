---
"@beff/aula-cli": patch
---

aula-cloud: the cookie of a sign-in that runs has a name from its `state`, and the request of an action that needs a sign-in goes back to the page that sent it. Two tabs of a browser can now sign in at the same time: before, the first tab that came back got "The sign-in took more than 10 minutes, or it started in another browser". A person who presses a button after their sign-in ended signs in and comes back to the page of the button: before, they got an empty page with the status 405.
