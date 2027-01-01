#!/bin/sh
# Runs before something is made: a file of the product changed, a job given to the builder or the
# designer, a page published. Making goes on once there is a note of the proposal and of the user's
# yes to it, because finding out why is dropped most easily at the moment of making, late in a long
# conversation. The Keeper's notes, files outside the product and work inside an agent pass. When anything here can't be read, the work goes on: a fault in this check never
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
  WHY="Nothing is made yet, because the proposal and the user's yes to it aren't written down."
else
  for LINE in issue solution yes; do
    [ -n "$WHY" ] || grep -q "^$LINE: *[^ ]" "$NOTE" || WHY="The line \"$LINE:\" in $NOTE is missing."
  done
  case "$(sed -n 's/^issue: *//p' "$NOTE" | head -n1)" in
    fault:*|item:*|override:*|sketch:*) ;;
    *)
      YES=$(sed -n 's/^yes: *//p' "$NOTE" | head -n1)
      WORDS=$(printf '%s' "$YES" | plain)
      LOG=$(field transcript_path)
      if [ -n "$WHY" ]; then :
      elif [ -z "$(printf '%s' "$YES" | tr -d '[:space:][:punct:]')" ]; then
        WHY="The yes in $NOTE holds no words; a \".\" only means carry on."
      elif [ -n "$WORDS" ] && [ -r "$LOG" ] && grep -q '"type":"user"' "$LOG" && ! grep '"type":"user"' "$LOG" | grep -v '"tool_use_id"' | plain | grep -qF "$WORDS"; then
        WHY="The yes in $NOTE is not in the user's own words: it is nowhere in what they wrote."
      fi ;;
  esac
fi
[ -n "$WHY" ] || exit 0

cat >&2 <<MSG
$WHY
Write $NOTE with three lines, then go on:
issue: as who, wanting what, so they can do what, and what stands in the way now, when something does
solution: what the proposal they agreed to changes, how that gets them there, and what stays as it is
yes: their answer to that proposal, copied word for word
The wish they came with is not a yes, nor is a "." or a question. If you can't fill in the issue, you don't know yet what they are after: ask them. If you can, but they haven't seen the proposal, show them that and wait. Start the first line with "issue: fault:" for a clear bug (you see the same fault they see, and there is one right outcome), "issue: item:" and its number for a backlog item agreed earlier, "issue: override:" when they overruled you, "issue: sketch:" and the idea it carries for something to look at together, apart from the product; the yes line then says why none is needed or where it was given.
MSG
exit 2
