#!/bin/bash
# Construiește APK-ul semnat: ./build.sh  → rezultă StUdyON-V.X.Y.Z.apk în acest folder
set -e
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
for f in app/src/main/assets/www/js/*.js; do node --check "$f"; done
./gradlew assembleRelease --no-daemon -q
# numele conține versiunea: MAJOR.FUNCȚII.PATCH (din app/build.gradle → versionName)
VER=$(grep -oP "versionName '\K[0-9.]+" app/build.gradle)
OUT="StUdyON-V.$VER.apk"
cp app/build/outputs/apk/release/app-release.apk "$OUT"
echo "Gata: $(pwd)/$OUT ($(du -h "$OUT" | cut -f1))"
