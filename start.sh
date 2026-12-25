#!/bin/sh
# Starts Beat on macOS or Linux, even if Node.js is not installed.
#
#   sh start.sh
#
# If this machine has Node.js 20 or newer, it is used. If not, the official Node.js 22 is downloaded into the
# ".node" folder inside this project (about 40 MB, checked against the published checksum). Nothing is installed
# on the system and no admin rights are needed. Then `npm start` does the rest.
set -eu
cd "$(dirname "$0")"

NEED=20
LINE="https://nodejs.org/dist/latest-v22.x"

say() { printf '%s\n' "$*"; }
die() { printf '\n%s\n\n' "$*" >&2; exit 1; }
fetch() { # url, file
  if command -v curl >/dev/null 2>&1; then curl -fL --progress-bar "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then wget -q --show-progress -O "$2" "$1"
  else die "This script needs curl or wget to download Node.js. Install Node.js yourself from https://nodejs.org and run: npm start"; fi
}

node_major() { "$1" -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0; }

have=0
if [ -z "${BEAT_FORCE_PORTABLE_NODE:-}" ] && command -v node >/dev/null 2>&1; then have=$(node_major node); fi

if [ "$have" -lt "$NEED" ]; then
  if [ ! -x .node/bin/node ] || [ "$(node_major .node/bin/node)" -lt "$NEED" ]; then
    case "$(uname -s)" in Linux) plat=linux ;; Darwin) plat=darwin ;; *) die "This script supports macOS and Linux. On Windows run start.bat. Otherwise install Node.js from https://nodejs.org" ;; esac
    case "$(uname -m)" in x86_64|amd64) cpu=x64 ;; arm64|aarch64) cpu=arm64 ;; armv7l) cpu=armv7l ;; *) die "No Node.js download for this processor ($(uname -m)). Install Node.js from https://nodejs.org" ;; esac

    say "Node.js $NEED or newer was not found, so Beat is downloading its own copy."
    say "It goes into the .node folder here. Nothing is installed on your system."
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    fetch "$LINE/SHASUMS256.txt" "$tmp/sums" || die "Could not reach nodejs.org. Check your internet connection and run: sh start.sh"
    entry=$(grep "node-v[0-9.]*-$plat-$cpu\.tar\.gz\$" "$tmp/sums" | head -n 1) || true
    [ -n "$entry" ] || die "Could not find a Node.js download for $plat-$cpu. Install Node.js from https://nodejs.org"
    want=${entry%% *}
    file=${entry##* }
    fetch "$LINE/$file" "$tmp/$file" || die "The Node.js download failed. Check your internet connection and run: sh start.sh"
    if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$tmp/$file" | cut -d ' ' -f 1); else got=$(shasum -a 256 "$tmp/$file" | cut -d ' ' -f 1); fi
    [ "$got" = "$want" ] || die "The Node.js download did not match its published checksum, so it was not used. Run again, or install Node.js from https://nodejs.org"
    rm -rf .node
    mkdir .node
    tar -xzf "$tmp/$file" -C .node --strip-components=1
    say "Node.js ready: $(.node/bin/node -v)"
  fi
  PATH="$PWD/.node/bin:$PATH"
  export PATH
fi

exec npm start
