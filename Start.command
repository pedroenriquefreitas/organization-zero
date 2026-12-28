#!/bin/zsh -il
# Double-click on a Mac to open Organization Zero. Close the window to stop it.
cd "${0:A:h}" || exit 1
command -v npm >/dev/null || { echo "Install Node.js from https://nodejs.org first, then try again."; exit 1; }
[[ -f .env ]] || cp .env.example .env
[[ -d node_modules ]] || npm install
(sleep 4; open "http://localhost:${PORT:-4000}") &
npm start
