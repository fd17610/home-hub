#!/bin/sh
# Compile le widget sans Android Studio (Ubuntu/Debian).
#   sudo apt install aapt apksigner zipalign dalvik-exchange openjdk-17-jdk-headless
#   ANDROID_JAR=/chemin/android.jar KEYSTORE=/chemin/cle.p12 KEYSTORE_PASS=... ./build.sh
# Garder toujours la même clé : Android refuse une mise à jour signée autrement.
set -eu
cd "$(dirname "$0")"
OUT=build; rm -rf $OUT; mkdir -p $OUT/gen $OUT/classes
aapt2 compile --dir res -o $OUT/res.zip
aapt2 link -I "$ANDROID_JAR" --manifest AndroidManifest.xml --java $OUT/gen -o $OUT/base.apk $OUT/res.zip
javac -nowarn --release 8 -encoding UTF-8 -cp "$ANDROID_JAR" -d $OUT/classes $(find src $OUT/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output=$OUT/classes.dex $OUT/classes
(cd $OUT && zip -q base.apk classes.dex)
zipalign -f 4 $OUT/base.apk $OUT/aligned.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --out $OUT/home-hub-widget.apk $OUT/aligned.apk
apksigner verify $OUT/home-hub-widget.apk
echo "$OUT/home-hub-widget.apk"
