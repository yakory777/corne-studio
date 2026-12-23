#!/bin/bash
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Установите Node.js LTS с https://nodejs.org и повторите запуск."
  read -r -p "Нажмите Enter для выхода: "
  exit 1
fi
if [ ! -x node_modules/.bin/electron ]; then
  npm ci
fi
npm start
