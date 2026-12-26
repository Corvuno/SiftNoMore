#!/bin/sh
# Runs before something is made: a file of the product changed, a job given to the builder or the
# designer, a page published. Making goes on once there is a note saying which issue it solves,
# with the user's own words, because that question is dropped most easily at the moment of making,
# late in a long conversation. The Keeper's notes, files outside the product and work inside an
# agent pass. When anything here can't be read, the work goes on: a fault in this check never
# stops a session.
IN=$(cat | tr -d '\n')
field() { printf '%s' "$IN" | sed -n "s/.*\"$1\" *: *\"\([^\"]*\)\".*/\1/p" | head -n1; }
SESSION=$(field session_id | tr -cd 'A-Za-z0-9_-' | cut -c1-80)
[ -n "$SESSION" ] || exit 0
case "$IN" in *'"agent_id"'*) exit 0 ;; esac
case "$(field tool_name)" in
  Agent|Task) case "$(field subagent_type)" in builder|designer) ;; *) exit 0 ;; esac ;;
  Edit|Write|NotebookEdit)
    HERE=$(cd "$(dirname "$0")/../.." 2>/dev/null && pwd -P) || exit 0
    FILE=$(field file_path); [ -n "$FILE" ] || FILE=$(field notebook_path)
    case "$FILE" in
      */.claude/keeper/*) exit 0 ;;
      "$HERE"/*) ;;
      /*) exit 0 ;;
    esac ;;
  Artifact) ;;
  *) exit 0 ;;
esac

NOTE="${TMPDIR:-/tmp}/keeper-issue-$SESSION"
plain() { sed 's/\\[nrt]/ /g; s/\\u[0-9a-fA-F]\{4\}//g' | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9'; }
WHY=""
if [ ! -s "$NOTE" ]; then
  WHY="Nothing is made yet, because it isn't written down which issue this solves."
else
  ISSUE=$(sed -n '1{s/^issue: *//;p;}' "$NOTE")
  case "$ISSUE" in
    fault:*|item:*|override:*|sketch:*|preview:*) ;;
    *)
      WORDS=$(printf '%s' "$ISSUE" | plain)
      LOG=$(field transcript_path)
      if [ "${#WORDS}" -lt 8 ]; then
        WHY="The issue in $NOTE is empty or too short to say what is wrong."
      elif [ -r "$LOG" ] && grep -q '"type":"user"' "$LOG" && ! grep '"type":"user"' "$LOG" | grep -v '"tool_use_id"' | plain | grep -qF "$WORDS"; then
        WHY="The issue in $NOTE is not in the user's own words: that sentence is nowhere in what they wrote."
      fi ;;
  esac
  for LINE in solves yes; do
    [ -n "$WHY" ] || grep -q "^$LINE: *[^ ]" "$NOTE" || WHY="The line \"$LINE:\" in $NOTE is missing."
  done
fi
[ -n "$WHY" ] || exit 0

cat >&2 <<MSG
$WHY
Write $NOTE with three lines, then go on:
issue: what is wrong or missing for them, copied word for word from their messages (not the solution they asked for)
solves: how what you are about to make takes that away, and what it leaves as it is
yes: their words asking for exactly this, or saying yes to your proposal
If their words don't hold the issue, you don't know it yet: ask them instead of making this. A "." or a question is not a yes. Start the first line with "fault:" for something broken with one right outcome, "item:" and its number for a backlog item agreed earlier, "override:" when they overruled you, "sketch:" and the idea it carries for something to look at together, apart from the product.
MSG
exit 2
