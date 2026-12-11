#!/usr/bin/env bash
# Minimal suite runner: execution infrastructure only. It discovers and runs
# the durable tests under tests/ and reports pass or fail; it contains no
# assertion and no test case of its own. Node 24 rejects a bare directory
# argument to --test, so discovery starts at the repository root.
set -euo pipefail

cd "$(dirname "$0")/.."

node --test
