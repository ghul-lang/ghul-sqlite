#!/bin/sh

# Runs the example and compares what it prints with run.expected.
#
#   ./check.sh llvm
#   ./check.sh wasm

set -eu

cd "$(dirname "$0")"

ghul run --target "$1" | diff run.expected -
