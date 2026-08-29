#!/bin/bash
# Cross-compile Doom2D Forever (FreePascal) to wasm32-wasip1.
set -euo pipefail

ROOT=/workspace
FPC="$ROOT/tools/source-main/compiler/ppcrosswasm32"
RTL="$ROOT/tools/source-main/rtl/units/wasm32-wasip1"
PKGS="$ROOT/tools/source-main/packages"
EXTRA="$ROOT/tools/fpc-wasm-units"
SRC="$ROOT/vendor/Doom2D-Forever/src"
OUT="$ROOT/public/game"
OBJ="$ROOT/tools/d2df-wasm-build"

mkdir -p "$EXTRA" "$OBJ" "$OUT"

COMMON=(
  -Twasip1
  -Fu"$RTL"
  -Fu"$EXTRA"
  -Fi"$PKGS/hash/src"
  -Fi"$PKGS/paszlib/src"
  -Fi"$PKGS/fcl-base/src"
  -Fi"$PKGS/rtl-objpas/src/inc"
  -FE"$EXTRA"
  -O1
  -Xs-
  -XX-
  -n
)

echo "== extra units =="
# md5
if [ ! -f "$EXTRA/md5.ppu" ]; then
  "$FPC" "${COMMON[@]}" "$PKGS/hash/src/md5.pp"
fi
# paszlib umbrella
if [ ! -f "$EXTRA/paszlib.ppu" ]; then
  "$FPC" "${COMMON[@]}" "$PKGS/paszlib/src/paszlib.pas"
fi
# streamex
if [ ! -f "$EXTRA/streamex.ppu" ]; then
  "$FPC" "${COMMON[@]}" "$PKGS/fcl-base/src/streamex.pp"
fi
# dateutils / strutils
if [ ! -f "$EXTRA/dateutils.ppu" ]; then
  "$FPC" "${COMMON[@]}" -Fi"$PKGS/rtl-objpas/src/inc" "$PKGS/rtl-objpas/src/inc/dateutils.pp"
fi
if [ ! -f "$EXTRA/strutils.ppu" ]; then
  "$FPC" "${COMMON[@]}" -Fi"$PKGS/rtl-objpas/src/inc" "$PKGS/rtl-objpas/src/inc/strutils.pp"
fi
if [ ! -f "$EXTRA/rtti.ppu" ]; then
  "$FPC" "${COMMON[@]}" -Fi"$PKGS/rtl-objpas/src/inc" -Fi"$PKGS/rtl-objpas/src/wasm32" "$PKGS/rtl-objpas/src/inc/rtti.pp"
fi
if [ ! -f "$EXTRA/generics.collections.ppu" ]; then
  "$FPC" "${COMMON[@]}" -Fu"$PKGS/rtl-generics/src" -Fi"$PKGS/rtl-generics/src" -Fi"$PKGS/rtl-generics/src/inc" \
    -Fi"$PKGS/rtl-objpas/src/inc" -Fi"$PKGS/rtl-objpas/src/wasm32" \
    "$PKGS/rtl-generics/src/generics.collections.pas"
fi

GAME_FLAGS=(
  -Twasip1
  -dUSE_WEB
  -dDISABLE_SOUND
  -Fu"$RTL"
  -Fu"$EXTRA"
  -Fu"$SRC/shared"
  -Fu"$SRC/nogl"
  -Fu"$SRC/engine"
  -Fu"$SRC/game"
  -Fu"$SRC/sfs"
  -Fu"$SRC/lib/enet"
  -Fu"$SRC/lib/vampimg"
  -Fu"$SRC/lib/vampimg/JpegLib"
  -Fu"$SRC/lib/vampimg/ZLib"
  -Fi"$SRC/shared"
  -Fi"$SRC/nogl"
  -Fi"$SRC/engine"
  -Fi"$SRC/game"
  -Fi"$SRC/lib/vampimg"
  -Fi"$SRC/lib/enet"
  -FE"$OBJ"
  -FU"$OBJ"
  -o"$OUT/Doom2DF.wasm"
  -O1
  -Xs-
  -XX-
  -n
  -Cs16777216
)

echo "== Doom2DF.wasm =="
"$FPC" "${GAME_FLAGS[@]}" "$SRC/game/Doom2DF.lpr"
ls -lh "$OUT/Doom2DF.wasm"
echo "OK"
