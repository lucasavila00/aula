// The link up of aula-ui as a link of the router.

import { createLink } from "@tanstack/react-router";

import { UpLink as PlainUpLink } from "aula-ui/up-link";

export const UpLink = createLink(PlainUpLink);
