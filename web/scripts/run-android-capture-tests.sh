#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/../android" || exit 1
./gradlew --no-daemon :app:connectedDebugAndroidTest
result=$?
mkdir -p android-diagnostics
adb logcat -d -s WpMangaEvidence:I > android-diagnostics/emulator-capture.log
python3 - <<'PY'
import base64
import json
import re
from pathlib import Path

directory = Path('android-diagnostics')
log = (directory / 'emulator-capture.log').read_text()
for mode in ('initial', 'repeat'):
    parts = re.findall(r'WP_CAPTURE_' + mode + r' (\d+) ([A-Za-z0-9+/=]+)', log)
    if not parts:
        continue
    content = ''.join(data for _, data in sorted(parts, key=lambda part: int(part[0])))
    report = json.loads(base64.b64decode(content))
    (directory / f'manga-capture-{mode}.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(f'WP_CAPTURE_{mode}={content}')
PY
diagnostic_result=$?
test "$result" -eq 0 && exit "$diagnostic_result"
exit "$result"
