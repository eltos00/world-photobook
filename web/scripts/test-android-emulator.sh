#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/../android" || exit 1
./gradlew --no-daemon :app:connectedDebugAndroidTest "-Pandroid.testInstrumentationRunnerArguments.fixtureRef=$WP_FIXTURE_REF"
result=$?
mkdir -p android-diagnostics
for item in authorized-sync native-position manhuaren manhuagui; do
    destination="android-diagnostics/android-$item.json"
    if ! adb exec-out run-as com.eltos00.worldphotobook.preview cat "files/android-$item.json" > "$destination" || ! test -s "$destination"; then
        rm -f "$destination"
    fi
done
exit "$result"
