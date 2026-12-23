#!/bin/sh
# Runs the app's real volume leveler over every film in .haptics-fixtures/films and scores it
# (docs/volume-leveler.md, "Measuring it"). Compiles the leveler by itself from Gradle's cache, so it
# needs no Gradle run. Setup of the films: scripts/haptics-ingest.py.
#
#   scripts/leveler-lab/run.sh                 the half hour from 55% of each film (about 2 minutes)
#   scripts/leveler-lab/run.sh full            whole films (about 10)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
W="$ROOT/.haptics-fixtures/leveler"; rm -rf "$W"; mkdir -p "$W/lib" "$W/kc" "$W/out" "$W/res"
G="${GRADLE_USER_HOME:-$HOME/.gradle}/caches/modules-2/files-2.1"
jar() { find "$G/$1" -name "$2" ! -name "*sources*" | sort | tail -1; }
K=2.4.21 # android/build.gradle kotlinVersion
cp "$(jar org.jetbrains.kotlin/kotlin-compiler-embeddable "*-$K.jar")" "$(jar org.jetbrains.kotlin/kotlin-script-runtime "*-$K.jar")" \
   "$(jar org.jetbrains.kotlin/kotlin-daemon-embeddable "*-$K.jar")" "$(jar org.jetbrains.kotlin/kotlin-reflect "*.jar")" \
   "$(jar org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm "*-1.8.0.jar")" "$(jar org.jetbrains.intellij.deps/trove4j "*.jar")" "$W/kc"
cp "$(jar org.jetbrains.kotlin/kotlin-stdlib "*-$K.jar")" "$(jar org.jetbrains/annotations "annotations-13.0.jar")" "$(jar com.google.guava/guava "*-android.jar")" "$W/lib"
for a in common exoplayer decoder; do unzip -p "$(jar androidx.media3/media3-$a "*.aar")" classes.jar > "$W/lib/m3-$a.jar"; done
unzip -p "$ROOT/android/app/libs/lib-decoder-ffmpeg-release.aar" classes.jar > "$W/lib/m3-ffmpeg.jar"
cp "${ANDROID_HOME:-C:/Android/sdk}/platforms/android-36/android.jar" "$W/lib"
echo 'package com.glide.app.player
internal class HeardAudio { fun stamp(us: Long) {} }' > "$W/Stub.kt"
cd "$W"
SEP=':'; case "$(uname)" in MINGW*|MSYS*) SEP=';' ;; esac
cp_of() { ls $@ | tr '\n' "$SEP"; }
P=../../android/app/src/main/java/com/glide/app/player
java -cp "$(cp_of kc/*.jar lib/kotlin*.jar lib/ann*.jar)" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -nowarn -no-stdlib -no-reflect \
    -Xskip-metadata-version-check -cp "$(cp_of lib/*.jar)" -d out ../../scripts/leveler-lab/Lab.kt Stub.kt $P/VolumeLeveler.kt $P/DialogueGain.kt
for f in ../films/*.mka; do
    d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f" | tr -d '\r' | cut -d. -f1)
    if [ "$1" = full ]; then echo "$f"; else echo "$f $((d * 55 / 100)) 1800"; echo "$(basename "$f" .mka) $((d * 55 / 100))" >> res/off.txt; fi
done | xargs -P 6 -L1 sh -c 'java -Xmx700m -XX:+UseSerialGC -cp "$0" LabKt $1 "res/$(basename $1 .mka).f32" com.glide.app.player.VolumeLeveler $2 $3' "out$SEP$(cp_of lib/*.jar)"
python "$HERE/score.py" res
