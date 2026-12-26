#!/bin/sh
# Installs or updates starling, the Sync server. Each GitHub release includes this script.
set -eu

releases="https://github.com/byearlybird/sync/releases/latest/download"
# Root installs it for every user, such as the one a service runs as.
if [ "$(id -u)" = 0 ]; then bin_dir=/usr/local/bin; else bin_dir="$HOME/.local/bin"; fi

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) echo "starling runs on Linux and macOS only" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) echo "starling needs an x64 or ARM64 processor" >&2; exit 1 ;;
esac

mkdir -p "$bin_dir"
# In the same directory, so the last step swaps the file at once, even if starling is running.
download="$(mktemp -d "$bin_dir/.starling.XXXXXX")"
trap 'rm -rf "$download"' EXIT

echo "Downloading starling for $os-$arch"
curl -fL --progress-bar "$releases/starling-$os-$arch.gz" -o "$download/starling.gz"
gunzip "$download/starling.gz"
chmod 755 "$download/starling"
mv "$download/starling" "$bin_dir/starling"
echo "Installed $bin_dir/starling"

case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) echo "To run it as \"starling\", add this to your shell's profile: export PATH=\"$bin_dir:\$PATH\"" ;;
esac
