#!/usr/bin/env bash
# Builds dist/SecondLook-<version>.apk without the Android SDK.
# Needs: JDK 17+, python3, and two jars from Maven Central:
#   com.google.android:android:4.1.1.4 (compile-time API stubs)
#   com.jakewharton.android.repackaged:dalvik-dx:9.0.0_r3 (dex compiler)
# Signing key: KEYSTORE (PKCS12, alias secondlook) and its password in KEYPASS_FILE.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(dirname "$HERE")"
JARS="${JARS:-/tmp/apk/dl}"; WORK="${WORK:-/tmp/apk/work}"; VERSION="${VERSION:-1.1}"; export VERSION; export VERSION_CODE="${VERSION_CODE:-2}"
KEYSTORE="${KEYSTORE:?set KEYSTORE}"; KEYPASS_FILE="${KEYPASS_FILE:?set KEYPASS_FILE}"
UPDATE_REPO="${UPDATE_REPO:-}"   # owner/name of the GitHub repo whose Releases carry updates; empty turns updates off
[[ -z "$UPDATE_REPO" || "$UPDATE_REPO" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || { echo "bad UPDATE_REPO"; exit 1; }
rm -rf "$WORK"; mkdir -p "$WORK/stubs" "$WORK/classes" "$WORK/www" "$WORK/gen/app/secondlook/chess"
printf 'package app.secondlook.chess;\nfinal class BuildInfo { static final String UPDATE_REPO = "%s"; }\n' "$UPDATE_REPO" > "$WORK/gen/app/secondlook/chess/BuildInfo.java"
javac --release 8 -nowarn -cp "$JARS/android-4.1.1.4.jar" -d "$WORK/stubs" "$HERE"/stubs/android/webkit/*.java
javac --release 8 -nowarn -cp "$JARS/android-4.1.1.4.jar:$WORK/stubs" -d "$WORK/classes" $(find "$HERE/src" "$WORK/gen" -name '*.java')
java -cp "$JARS/dalvik-dx-9.0.0_r3.jar" com.android.dx.command.Main --dex --min-sdk-version=24 --output="$WORK/classes.dex" "$WORK/classes"
# the web app, as served inside the APK
( cd "$ROOT" && cp index.html *.js LICENSE.txt "$WORK/www/" && cp -r styles app icons manifest.webmanifest "$WORK/www/" \
  && mkdir -p "$WORK/www/lib" "$WORK/www/engine" "$WORK/www/data" "$WORK/www/fonts" \
  && cp lib/chess.js "$WORK/www/lib/" && cp engine/stockfish.js engine/stockfish.wasm engine/stockfish-asm.js "$WORK/www/engine/" \
  && cp data/*.json "$WORK/www/data/" && cp fonts/*.woff2 "$WORK/www/fonts/" )
python3 -I "$HERE/tools/apkbuild.py" "$WORK/classes.dex" "$WORK/www" "$HERE/res" "$WORK/unsigned.apk"
mkdir -p "$ROOT/dist"; OUT="$ROOT/dist/SecondLook-$VERSION.apk"
cp "$WORK/unsigned.apk" "$OUT"
jarsigner -keystore "$KEYSTORE" -storepass "$(cat "$KEYPASS_FILE")" -sigalg SHA256withRSA -digestalg SHA-256 "$OUT" secondlook
jarsigner -verify "$OUT"
echo "built $OUT"
