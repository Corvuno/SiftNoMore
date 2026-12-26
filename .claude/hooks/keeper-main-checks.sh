#!/bin/sh
# The product's checks on GitHub, told in as few words as possible. The workflow file is named in
# .claude/keeper/checks-workflow (one line, e.g. "checks.yml").
#   keeper-main-checks.sh               session start: the last run on main, so a red one is fixed
#                                       before other work. Never blocks the session, and prints
#                                       nothing when no workflow is named.
#   keeper-main-checks.sh --wait [sha]  after a push: waits for that commit's run (HEAD when left
#                                       out) and prints one line, plus the end of the failing step
#                                       when it is red. Exit 0 green, 1 red, 2 no result.
#                                       Run it in the background: waiting then costs nothing.
DIR="${CLAUDE_PROJECT_DIR:-.}"
WAIT=""; [ "$1" = "--wait" ] && WAIT=1
if [ ! -f "$DIR/.claude/keeper/checks-workflow" ]; then
  [ -n "$WAIT" ] || exit 0
  echo "Checks: no workflow is named in .claude/keeper/checks-workflow."; exit 2
fi
WF=$(head -n1 "$DIR/.claude/keeper/checks-workflow" | tr -d ' \r')
REPO=$(git -C "$DIR" remote get-url origin 2>/dev/null | sed -E 's#^.*github\.com[:/]##; s#^.*/git/##; s#\.git$##')
if [ -z "$WF" ] || [ -z "$REPO" ]; then
  [ -n "$WAIT" ] || exit 0
  echo "Checks: the workflow or the repository could not be read."; exit 2
fi

# ask <api path> <jq filter>: through gh, or without signing in when gh can't.
ask() {
  A=""
  if command -v gh >/dev/null 2>&1; then
    A=$(timeout 15 gh api "$1" --jq "$2" 2>/dev/null) || A=""   # gh prints the error body on failure
  fi
  if [ -z "$A" ] && command -v curl >/dev/null 2>&1 && command -v jq >/dev/null 2>&1; then
    A=$(timeout 15 curl -fsS "https://api.github.com/$1" 2>/dev/null | jq -r "$2" 2>/dev/null)
  fi
  printf '%s\n' "$A"
}

if [ -n "$WAIT" ]; then
  SHA=$(git -C "$DIR" rev-parse "${2:-HEAD}" 2>/dev/null) || { echo "Checks: no such commit: $2"; exit 2; }
  SHORT=$(printf %.7s "$SHA")
  EVERY=${KEEPER_CHECKS_EVERY:-30}; TRIES=0; ID=""
  while :; do
    R=$(ask "repos/$REPO/actions/workflows/$WF/runs?head_sha=$SHA&per_page=1" \
      '.workflow_runs[0] // empty | "\(.id) \(.status) \(.conclusion // "-")"')
    set -- $R
    [ -n "$1" ] && ID=$1
    [ "$2" = completed ] && break
    TRIES=$((TRIES + 1))
    if [ -z "$ID" ] && [ $TRIES -ge 6 ]; then
      echo "Checks on $SHORT: no run found. Either this change doesn't start one, or GitHub couldn't be read."; exit 2
    fi
    if [ $TRIES -ge 80 ]; then echo "Checks on $SHORT: still running, run $ID. Stopped waiting."; exit 2; fi
    sleep "$EVERY"
  done
  case "$3" in
    success) echo "Checks on $SHORT: green."; exit 0 ;;
    cancelled|skipped) echo "Checks on $SHORT: $3, so no result. A newer push may have taken over."; exit 2 ;;
  esac
  echo "Checks on $SHORT: RED ($3), run $ID."
  ask "repos/$REPO/actions/runs/$ID/jobs?per_page=100" \
    '.jobs[] | select(.conclusion == "failure" or .conclusion == "timed_out") | "\(.id) \(.name): \([.steps[]? | select(.conclusion == "failure") | .name] | join(", "))"' |
  while read -r JOB WHAT; do
    [ -n "$JOB" ] || continue
    echo "Failed: $WHAT"
    # The step that failed, up to its first error line, without times and colours.
    LOG=$(timeout 60 gh api "repos/$REPO/actions/jobs/$JOB/logs" 2>/dev/null </dev/null) || LOG=""
    [ -n "$LOG" ] || { echo "(its log could not be read)"; continue; }
    printf '%s\n' "$LOG" | sed -E "s/^[^ ]*Z //; s/$(printf '\033')\[[0-9;]*m//g" |
      awk '/^##\[group\]Run / { n = 0 } { l[n++] = $0 } /^##\[error\]/ { exit }
           END { for (i = 0; i < n; i++) print l[i] }' | tail -n 30 | cut -c1-300
  done
  exit 1
fi

R=$(ask "repos/$REPO/actions/workflows/$WF/runs?branch=main&per_page=1" \
  '.workflow_runs[0] | "\(.head_sha[0:7]) \(.status) \(.conclusion // "-") \(.display_title)"')
case "$R" in null\ *)
  echo "Checks on main: no run yet."
  exit 0 ;;
esac
if [ -z "$R" ]; then
  echo "Checks on main: could not be read at session start. Look before building."
  exit 0
fi
set -- $R
SHA=$1; STATUS=$2; RESULT=$3; shift 3
case "$STATUS:$RESULT" in
  completed:success) echo "Checks on main: green (last run: $*, $SHA)." ;;
  completed:*) echo "Checks on main: RED ($RESULT) on \"$*\" ($SHA). Fix this first, before any other work." ;;
  *) echo "Checks on main: still running for \"$*\" ($SHA). Look again before landing anything that touches the same code." ;;
esac
exit 0
