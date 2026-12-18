#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" >/dev/null 2>&1; then
  version=v24.24.0
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) arch=darwin-arm64; hash=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    Darwin-x86_64) arch=darwin-x64; hash=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    Linux-aarch64) arch=linux-arm64; hash=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
    Linux-x86_64) arch=linux-x64; hash=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
    *) echo "Ask your assistant or administrator for Node.js 24 or later on this platform."; exit 1 ;;
  esac
  bundle="node-$version-$arch"
  cache="$HOME/.qa-agent/runtime"
  if [ ! -x "$cache/$bundle/bin/node" ]; then
    echo 'Preparing a verified, private copy of Node.js for QA Agent…'
    umask 077
    mkdir -p "$cache"
    stage=$(mktemp -d "$cache/setup.XXXXXXXX")
    curl --fail --silent --show-error --proto '=https' --max-time 240 -o "$stage/node.tar.gz" "https://nodejs.org/dist/$version/$bundle.tar.gz"
    if command -v sha256sum >/dev/null; then
      actual=$(sha256sum <"$stage/node.tar.gz")
    else
      actual=$(shasum -a 256 <"$stage/node.tar.gz")
    fi
    if [ "${actual%% *}" != "$hash" ]; then
      echo 'Download verification failed. Ask your administrator for a verified runtime.'
      exit 1
    fi
    tar -xzf "$stage/node.tar.gz" -C "$stage"
    mv "$stage/$bundle" "$cache/"
    rm "$stage/node.tar.gz"
    rmdir "$stage"
  fi
  export PATH="$cache/$bundle/bin:$PATH"
fi
case "${1:-}" in
  --prepare) exec node -p "process.execPath" ;;
  --smoke) exec node scripts/desktop.mjs --smoke ;;
  *) exec node scripts/desktop.mjs ;;
esac
