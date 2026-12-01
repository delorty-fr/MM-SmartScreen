#!/bin/bash

# Get the directory where this script is located
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Change to the script directory
cd "$SCRIPT_DIR"

# Start MagicMirror. Pass "debug" (or -d / --debug) to open Electron's DevTools panel.
case "$1" in
  debug|-d|--debug)
    echo "Starting MagicMirror in debug mode (DevTools open)..."
    npm run start:dev
    ;;
  *)
    npm start
    ;;
esac
