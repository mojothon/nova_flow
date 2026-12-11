#!/usr/bin/env bash
# Build the Nova Flow backend binary (nova_flow_bin).
#
# Nova 5.x's HTTP server core calls the CPython C-API (PyGILState_Ensure /
# Release) directly. `mojo run` cannot materialize those symbols in its JIT
# session, so the server must be linked against libpython and run as a binary.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV=.pixi/envs/default
if [ ! -x "$ENV/bin/mojo" ]; then
  echo "mojo not found under $ENV/bin — run 'pixi install' first" >&2
  exit 1
fi

export PATH="$(pwd)/$ENV/bin:$PATH"
export MODULAR_HOME="$(pwd)/$ENV/share/max"
export LD_LIBRARY_PATH="$(pwd)/$ENV/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

# A root-level .mojoc left by an older compiler can crash `mojo build` before
# it reports any useful error. Regenerate it with the current toolchain.
rm -f nova_flow.mojoc
mojo precompile src/nova_flow -o nova_flow.mojoc
mojo build -I src main.mojo -o nova_flow_bin \
  -Xlinker -L"$(pwd)/$ENV/lib" -Xlinker -lpython3.14
echo "built ./nova_flow_bin"
