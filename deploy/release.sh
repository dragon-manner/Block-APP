#!/usr/bin/env bash
# Publish a release the apps pick up on their own:   deploy/release.sh 2.1.0 "What changed"
#
# The phone checks this repo's latest GitHub release (android/.../sync/Updater.kt) and offers
# any newer tag that carries an .apk. The APK has to be built here: Android only lets an APK
# signed with the installed app's key update it, and that key is this machine's (CI signs with
# a throwaway one, see .github/workflows/release.yml). Pushing the tag also starts CI, which
# adds the desktop installers, server and extension to the same release.
set -euo pipefail
cd "$(dirname "$0")/.."

V="${1:?usage: deploy/release.sh <version, e.g. 2.1.0> [notes]}"
NOTES="${2:-Canopy $V}"
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "The version must look like 2.1.0"; exit 1; }
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Commit your changes first: a release is cut from a commit."
  exit 1
fi
if gh release view "v$V" >/dev/null 2>&1; then
  echo "v$V already exists."
  exit 1
fi

# The phone compares versionName with the tag, so they have to agree. versionCode only has to
# grow, or Android refuses the update as a downgrade.
G=android/app/build.gradle.kts
CODE=$(sed -nE 's/^[[:space:]]*versionCode = ([0-9]+).*/\1/p' "$G")
sed -i -E "s/^([[:space:]]*versionCode = )[0-9]+/\1$((CODE + 1))/; s/^([[:space:]]*versionName = )\"[^\"]*\"/\1\"$V\"/" "$G"
for f in desktop/src-tauri/tauri.conf.json desktop/package.json ui/package.json; do
  sed -i -E "0,/\"version\": \"[^\"]*\"/s//\"version\": \"$V\"/" "$f"
done
sed -i -E "0,/^version = \"[^\"]*\"/s//version = \"$V\"/" desktop/src-tauri/Cargo.toml

make sync
(cd android && ./gradlew assembleRelease)
mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk "dist/keel-android-$V.apk"

git commit -qam "Release $V"
git tag "v$V"
git push -q origin HEAD "v$V"
gh release create "v$V" "dist/keel-android-$V.apk" --verify-tag --title "Canopy $V" --notes "$NOTES"
echo
echo "Released v$V with the APK. Phones offer it within 6 hours, or now from Devices → Check for updates."

# The Windows and Linux installers, server and extension come from CI, ~8 minutes after the tag.
# A release that only showed the APK read as "Windows wasn't released", so wait for them here.
echo "Waiting for CI to attach the Windows, Linux, server and extension builds…"
RUN=""
for _ in $(seq 1 30); do
  RUN=$(gh run list --workflow release.yml --branch "v$V" --limit 1 --json databaseId -q '.[0].databaseId' 2>/dev/null || true)
  [ -n "$RUN" ] && break
  sleep 5
done
if [ -n "$RUN" ] && gh run watch "$RUN" --exit-status >/dev/null; then
  echo "All platforms attached:"
  gh release view "v$V" --json assets -q '.assets[].name' | sed 's/^/  /'
else
  echo "CI didn't finish cleanly: only the APK is on v$V. See: gh run view ${RUN:-<run>} --log-failed"
  exit 1
fi
