#!/usr/bin/env bash
# Uploads the working tree as it is to github.com/fauux01/1942reforged (main),
# as one snapshot commit on top of the last one there (features/reforged-desktop-app).
# The local branch, its index and `origin` (upstream sila-skandia/bfstats) are not touched.
#
#   scripts/push-github.sh "what changed"
#
# gh must be signed in as fauux01 (gh auth switch -u fauux01): git pushes as gh's active account.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

REMOTE=fauux
# The push goes as gh's active account; another signed-in account would be refused or push as the wrong user.
who=$(gh api user --jq .login 2>/dev/null || true)
[ "$who" = fauux01 ] || { echo "gh is signed in as '${who:-nobody}', not fauux01. Run: gh auth switch -u fauux01" >&2; exit 1; }
URL=https://github.com/fauux01/1942reforged.git
MSG=${1:-"Snapshot $(date +%Y-%m-%d)"}

git remote get-url "$REMOTE" >/dev/null 2>&1 || git remote add "$REMOTE" "$URL"

idx=$(mktemp)
trap 'rm -f "$idx"' EXIT
export GIT_INDEX_FILE=$idx
git read-tree HEAD
git add -A
# Extracted retail game files stay out of the public repository.
git rm -q --cached --ignore-unmatch -- 'tools/bf1942-models/viewer/models/viewmodels/*.glb'
tree=$(git write-tree)

parent=()
if git -c credential.helper= -c 'credential.helper=!gh auth git-credential' fetch -q "$REMOTE" main 2>/dev/null; then
  [ "$(git rev-parse 'FETCH_HEAD^{tree}')" = "$tree" ] && { echo "Nothing new to upload."; exit 0; }
  parent=(-p FETCH_HEAD)
fi

# The noreply address keeps the personal email out of the public history.
export GIT_AUTHOR_NAME=fauux01 GIT_COMMITTER_NAME=fauux01
export GIT_AUTHOR_EMAIL=365981279+fauux01@users.noreply.github.com GIT_COMMITTER_EMAIL=365981279+fauux01@users.noreply.github.com
commit=$(git commit-tree "$tree" ${parent[@]+"${parent[@]}"} -m "$MSG")
# gh's active account (not the keychain, which may hold another login) authenticates the push.
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push "$REMOTE" "$commit:refs/heads/main"
echo "Uploaded $commit to $URL"
