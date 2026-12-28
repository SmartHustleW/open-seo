#!/usr/bin/env bash
# Only inspect commit objects. Never check out or run the upstream tree.
set -euo pipefail
tip=$(git rev-parse --verify "${1:-FETCH_HEAD}^{commit}")
base=$(git merge-base HEAD "$tip")
count=$(git rev-list --count "HEAD..$tip")
echo "Upstream $tip has $count new commits since $base." | tee -a "$GITHUB_STEP_SUMMARY"
if [ "$count" = 0 ]; then
  echo "changed=false" >> "$GITHUB_OUTPUT"
  exit 0
fi
echo "changed=true" >> "$GITHUB_OUTPUT"
echo "[Compare the changes](https://github.com/$GITHUB_REPOSITORY/compare/main...every-app:main)" >> "$GITHUB_STEP_SUMMARY"
# Exit 1 indicates conflicts. Unexpected Git failures must stop the job.
if git merge-tree --write-tree --name-only HEAD "$tip" > "$RUNNER_TEMP/merge-report"; then
  echo "Git found no conflicts. Test the combined code and migrations before merging." >> "$GITHUB_STEP_SUMMARY"
else
  status=$?
  if [ "$status" != 1 ]; then exit "$status"; fi
  echo "::warning::Merge conflicts detected. See the job summary."
  echo "Conflicting paths at the time of the check" >> "$GITHUB_STEP_SUMMARY"
  sed '1d; /^$/q; s/^/    /' "$RUNNER_TEMP/merge-report" >> "$GITHUB_STEP_SUMMARY"
fi
