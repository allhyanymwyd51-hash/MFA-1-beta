#!/usr/bin/env bash
# Builds VICE-HORIZON.apk from the vite build (dist/) using raw Android build tools.
# Requires: ANDROID_HOME with platforms;android-34 + build-tools;34.0.0, JDK 17.
set -euo pipefail
cd "$(dirname "$0")/.."

BT="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM="$ANDROID_HOME/platforms/android-34/android.jar"
OUT="build/apk"

echo "==> Preparing output dirs"
rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/dex" "$OUT/apk"

echo "==> Bundling web assets into APK assets/www"
mkdir -p "$OUT/apk/assets/www"
cp -r dist/* "$OUT/apk/assets/www/"

echo "==> Compiling resources (aapt2)"
"$BT/aapt2" compile --dir android/res -o "$OUT/res.zip"
"$BT/aapt2" link \
  -o "$OUT/base.apk" \
  -I "$PLATFORM" \
  --manifest android/AndroidManifest.xml \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --java "$OUT/classes" \
  --auto-add-overlay \
  "$OUT/res.zip"

echo "==> Compiling Java -> dex"
javac -source 1.8 -target 1.8 \
  -bootclasspath "$PLATFORM" \
  -classpath "$PLATFORM" \
  -d "$OUT/classes" \
  android/src/com/vicehorizon/game/MainActivity.java \
  "$OUT/classes/com/vicehorizon/game/R.java"

"$BT/d8" --release --min-api 24 --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && zip -q -u ../base.apk classes.dex)

echo "==> Adding assets"
(cd "$OUT/apk" && zip -q -r ../base.apk assets)

echo "==> Zipalign"
"$BT/zipalign" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"

echo "==> Generating keystore & signing"
KS="$OUT/vice-horizon.keystore"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -alias vicehorizon \
    -storepass vicehorizon2027 -keypass vicehorizon2027 \
    -dname "CN=VICE HORIZON, O=Leonida" -keyalg RSA -keysize 2048 -validity 10000
fi
"$BT/apksigner" sign \
  --ks "$KS" --ks-pass pass:vicehorizon2027 --key-pass pass:vicehorizon2027 \
  --out "VICE-HORIZON.apk" \
  "$OUT/aligned.apk"

"$BT/apksigner" verify --print-certs "VICE-HORIZON.apk" | head -4
echo "==> DONE: $(ls -la VICE-HORIZON.apk)"
