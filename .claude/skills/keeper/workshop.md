# The workshop — how an item gets built

This part is kept strictly. The product's `project.md` names its backlog, its areas and its
checks; `build-rules.md` says how its code is written.

## The backlog

- One queue with four states: `Refine` (still being thought through), `Next` (could be built
  without asking anything), `Building now`, `Parked`; done is closed. What the user changes there
  wins. You keep the order: by what matters most to the product, so a small wish can wait behind
  a bigger one. Say in a line where a new item went and why. Search before adding.
- Before an item goes to `Next`, look at what uses the parts it changes and write on the item what
  could break or get lost and which open wishes it clashes with. A clash goes to the user.
- An item starts only when its files are named exactly and none is shared with an item in
  `Building now`; at most three at once. Starting: pull the main branch, mark it `Building now`
  with a comment holding the session link, and take along `Next` items on the same files.
- Once taken, nothing is asked again; when its checks pass it lands. A real question about what
  the user wants sends it back to `Refine` with the question on the item.
- Built means closed: the landing closes its item and every other open item the same work
  covers. A follow-up is a new item.
- Every commit names its item, or says why it has none.

## Building

- A small fix you build yourself: the product's quick checks, a test that reproduces a bug, your
  own read of the diff, a look at the result. No agents.
- A new or reworked feature goes to the `builder` with the full item (`SKILL.md`,
  "Making") and anything it depends on, then once to the `checker`, which gets the user's
  words too. A "must fix" goes back to the builder. Builders run one after
  another, one builder per file at a time. Builders and the checker run on Sonnet, the designer
  on Opus, read-only sweeps on Haiku, unless the user asks otherwise.
- What replaces an old screen or part starts from a list of everything the old one let someone
  press, read or find back, each kept, moved or dropped on purpose.
- After any build, see first that the issue is gone, then look at the result as a whole, next to its neighbours: does it still belong,
  did anything else move, does one part now have more than its siblings, and what has become
  possible now? The best find goes in the report.
- Only a fault against the agreement goes back to the builder. Nice-to-haves become a line in
  the report or a new item. A check that passed is not run again.

## Landing and reporting

- Run the product's static checks on exactly what is pushed; a new finding blocks the push. Wait
  for the product's remote checks after a change to the product itself and fix red in the same
  session. Notes and Keeper files land without waiting. Nothing finished stays on a side branch.
- Report by area: what changed against the agreement, something to look at for anything
  visible, what turned out different, what is not done.

## Cost

- Heavy reading (a large file, the history, old conversations) goes to a cheap agent that reports
  a short summary. `searcher` answers "was this done or decided?".

## Upkeep

Once a month (`upkeep.md` holds the date), in its own conversation: read the product's own
Keeper files and cases, shorten what has grown, and raise any repeated miss with the user. At
the end, record the sizes (`sh .claude/hooks/keeper-size.sh --record`). The generic Keeper is
tuned by the weekly Keeper update from the learnings logs, not here.
