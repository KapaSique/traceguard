# Source this file to use Node 24 (required by Forge CLI) in the current shell:
#   source scripts/env.sh && forge --version
export PATH="/opt/homebrew/opt/node@24/bin:$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)/node_modules/.bin:$PATH"
