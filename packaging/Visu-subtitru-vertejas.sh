#!/bin/sh
d=$(cd "$(dirname "$0")" && pwd)
case $(uname -m) in aarch64|arm64) a=arm64;; *) a=amd64;; esac
exec "$d/Visu-subtitru-vertejas-$a" "$@"
