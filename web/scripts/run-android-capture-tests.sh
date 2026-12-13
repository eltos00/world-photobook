#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/../android" || exit 1
./gradlew --no-daemon :app:connectedDebugAndroidTest
result=$?
mkdir -p android-diagnostics
for report in initial repeat; do
    output="android-diagnostics/manga-capture-$report.json"
    if ! adb exec-out run-as com.eltos00.worldphotobook.preview cat "files/manga-capture-$report.json" > "$output" || ! test -s "$output"; then
        rm -f "$output"
    else
        # 固定 CC0 作品的診斷不含帳號資料，可從 CI 日誌取回驗收 JSON。
        printf 'WP_CAPTURE_%s=%s\n' "$report" "$(base64 -w0 "$output")"
    fi
done
exit "$result"
