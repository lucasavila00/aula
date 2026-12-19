# The Container of each build (wrangler.jsonc): Node for `npm ci` and the CLI of aula, and git for
# the commit and the merge of publish. The Worker runs every command in it; it serves nothing.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
RUN apk add --no-cache git
CMD ["sleep", "infinity"]
