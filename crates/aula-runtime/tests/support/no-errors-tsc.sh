#!/bin/sh
# A `tsc` that finds no error in any file. The answers of `tsc --api` are JSON after a `Content-Length`.
while read -r _ length; do
    read -r _
    body=$(dd bs=1 count="${length%?}" 2>/dev/null)
    id=${body#*\"id\":}
    case $body in
        *'"method":"getSourceFileNames"'*) result='[]' ;;
        *Diagnostics\"*) result=null ;;
        *) result='{}' ;;
    esac
    answer="{\"id\":${id%%,*},\"result\":$result}"
    printf 'Content-Length: %s\r\n\r\n%s' "${#answer}" "$answer"
done
