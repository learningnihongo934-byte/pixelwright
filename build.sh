#!/usr/bin/env bash
# Pixelwright: check, test, install, publish.
#   ./build.sh           validate the plugin and run the tests
#   ./build.sh install   also install the Claude Code plugin and the `pixelwright` command (~/.local/bin)
#   ./build.sh showcase  re-render the test set and the site images from examples/
#   ./build.sh deploy    also publish site/ to https://pixelwright.rennko.tech (Cloudflare Workers)
set -euo pipefail
cd "$(dirname "$0")"

claude plugin validate . >/dev/null && echo "plugin: valid"
node --test tests/*.test.mjs 2>&1 | grep -E '^ℹ (pass|fail)'

case "${1:-}" in
  install)
    mkdir -p "$HOME/.local/bin"
    ln -sf "$PWD/bin/pixelwright.mjs" "$HOME/.local/bin/pixelwright"
    claude plugin marketplace add "$PWD" 2>/dev/null || claude plugin marketplace update pixelwright 2>/dev/null || true
    claude plugin install pixelwright@pixelwright 2>/dev/null || claude plugin update pixelwright@pixelwright 2>/dev/null || true
    echo "Installed. 'pixelwright' works in a new shell; run /reload-plugins in open Claude Code sessions." ;;
  showcase) node examples/showcase.mjs ;;
  deploy) node examples/showcase.mjs && npx -y wrangler@4 deploy ;;
esac
