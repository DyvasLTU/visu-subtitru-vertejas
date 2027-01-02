#!/bin/sh
# Builds dist/Visu-subtitru-vertejas-<version>-Android.apk. Needs the Android SDK (ANDROID_HOME), its NDK, Go and Java.
# ANDROID_KEY is the signing key: a PKCS12 file in base64, kept only in the repository secrets.
# Without it, or with DEBUG=1, the app gets a throwaway key and is good only for tests.
set -eu
cd "$(dirname "$0")/../.."
# For the update test: V is another version, LATEST an address in place of GitHub, TESTKEY a key kept between builds, ABIS fewer processors.
v=${V:-$(tr -d '[:space:]' < VERSION)}
code=$(echo "$v" | awk -F. '{print $1 * 10000 + $2 * 100 + $3}')
bt=$(ls -d "$ANDROID_HOME"/build-tools/3[6-9].* | tail -1); sdk=$ANDROID_HOME/platforms/android-34/android.jar
ndk=$(ls -d "$ANDROID_HOME"/ndk/* | tail -1)/toolchains/llvm/prebuilt/linux-x86_64/bin
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
mkdir -p dist "$w/classes" "$w/gen"
lib() { # Android name, Go name, compiler
  mkdir -p "$w/lib/$1"
  GOOS=android GOARCH=$2 GOARM=7 CGO_ENABLED=1 CC="$ndk/$3-clang" go build -trimpath -buildmode=c-shared -ldflags "-s -w -X main.version=$v ${LATEST:+-X main.latestURL=$LATEST/latest -X main.assetPrefix=$LATEST/} -extldflags=-Wl,-z,max-page-size=16384,-soname,libprogram.so" -o "$w/lib/$1/libprogram.so" .
  rm -f "$w/lib/$1/libprogram.h"
}
if [ -z "${ABIS:-}" ]; then
  lib arm64-v8a arm64 aarch64-linux-android26
  lib armeabi-v7a arm armv7a-linux-androideabi26
fi
lib x86_64 amd64 x86_64-linux-android26
"$bt/aapt2" compile --dir packaging/android/res -o "$w/res.zip"
"$bt/aapt2" link ${DEBUG:+--debug-mode} -I "$sdk" --manifest packaging/android/AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 34 \
  --version-code "$code" --version-name "$v" --java "$w/gen" -o "$w/app.apk" "$w/res.zip"
javac -nowarn -source 11 -target 11 -classpath "$sdk" -d "$w/classes" packaging/android/src/*.java $(find "$w/gen" -name '*.java')
"$bt/d8" --release --min-api 26 --lib "$sdk" --output "$w" $(find "$w/classes" -name '*.class')
(cd "$w" && zip -q -r app.apk classes.dex lib)
"$bt/zipalign" -f -p 4 "$w/app.apk" "$w/aligned.apk"
if [ -n "${ANDROID_KEY:-}" ] && [ -z "${DEBUG:-}" ]; then
  printf %s "$ANDROID_KEY" | base64 -d > "$w/key.p12"
else
  k=${TESTKEY:-$w/key.p12}
  [ -f "$k" ] || keytool -genkeypair -keystore "$k" -storetype PKCS12 -storepass android -alias key -keyalg RSA -keysize 2048 -validity 10000 -dname CN=Test 2>/dev/null
  [ "$k" = "$w/key.p12" ] || cp "$k" "$w/key.p12"
fi
out=${OUT:-dist/Visu-subtitru-vertejas-$v-Android.apk}
"$bt/apksigner" sign --ks "$w/key.p12" --ks-type PKCS12 --ks-pass pass:android --out "$out" "$w/aligned.apk"
rm -f "$out.idsig"
"$bt/apksigner" verify "$out"
if [ -z "${DEBUG:-}" ]; then
  d="$w/Visu Subtitru Vertejas $v Android"; mkdir "$d"; cp "$out" "$d/Visu-subtitru-vertejas.apk"; cp -r packaging/licencijos "$d/"
  sed "s/{VERSION}/$v/" packaging/SKAITYK-android.txt > "$d/SKAITYK.txt"
  z="$PWD/dist/Visu Subtitru Vertejas $v Android.zip"; rm -f "$z"; (cd "$w" && zip -q -r "$z" "$(basename "$d")")
fi
ls -l "$out"
