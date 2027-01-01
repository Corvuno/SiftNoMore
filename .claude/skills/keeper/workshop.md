# The workshop — how an item gets built

This part is kept strictly. The product's `project.md` names its backlog, its areas and its
checks; `build-rules.md` says how its code is written.

## The backlog

- One queue with four states: `Refine` (still being thought through), `Next` (its proposal has
  the user's yes), `Building now`, `Parked`; done is closed. What the user changes there
  wins. You keep the order: by what matters most to the product, so a small wish can wait behind
  a bigger one. Say in a line where a new item went and why. Search before adding.
- Before an item goes to `Next`, look at what uses the parts it changes and write on the item what
  could break or get lost and which open wishes it clashes with. A clash goes to the user.
- An item starts only when the item it waits for is closed, its files are named exactly and none is shared with an item in
  `Building now`; at most three at once. Starting: pull the main branch, mark it `Building now`
  with a comment holding the session link, and take along `Next` items on the same files.
- Once taken, nothing is asked again; when its checks pass it lands. A real question about what
  the user wants sends it back to `Refine` with the question on the item.
- Built means closed: the landing closes its item and every other open item the same work
  covers. A follow-up is a new item.
- Every commit names its item, or says why it has none.

## Building

- A small fix you build yourself: a test that reproduces a bug, your own read of the diff, a look
  at the result. No agents.
- A new or reworked feature goes to the `builder` with the full item (`SKILL.md`,
  "Making") and anything it depends on, then once to the `checker`, which gets the agreed
  proposal too. A "must fix" goes back to the builder. Builders run one after
  another, one builder per file at a time. Builders and the checker run on Sonnet, the designer
  on Opus, read-only sweeps on Haiku, unless the user asks otherwise.
- What replaces an old screen or part starts from a list of everything the old one let someone
  press, read or find back, each kept, moved or dropped on purpose.
- After any build, see first that the user can now do what the proposal was for, then look at the result as a whole, next to its neighbours: does it still belong,
  did anything else move, does one part now have more than its siblings, and what has become
  possible now? The best find goes in the report.
- Only a fault against the agreement goes back to the builder. Nice-to-haves become a line in
  the report or a new item. A check that passed is not run again.

## Checks

You want GitHub to do the checking. A test suite run in a conversation costs the user tokens for
every line it prints and every turn spent on it; on GitHub it costs none, runs the same way every
time, and also catches what nobody thought to run. So the conversation is kept for thinking, and
the machine there does what a machine can.

- **What runs there.** One workflow, on every push to main: all the tests, and the checks for good
  code that the language's own tools give, such as TypeScript's type check (it reads plain
  JavaScript too) with ESLint, clippy and rustfmt for Rust, ruff for Python. Faults that were
  already there are kept in a baseline, so that only new ones turn it red. A product with code
  that has no such workflow, or only part of it, has a weak spot: add what is missing along with
  the next build, and name the workflow in `.claude/keeper/checks-workflow`.
- **What runs here.** Only what you need while making: the one test you are working on, and a look
  at the result. Where a push to main is live at once, the quick static check runs before the push
  too, printing only what it finds. A workflow that publishes does so after its checks are green.
- **Getting the result.** After the push, start
  `sh .claude/hooks/keeper-main-checks.sh --wait` in the background and go on. It waits for that
  commit and comes back with one line, or with the end of the step that failed. Looking again and
  again, or reading a whole log, spends what you saved. Its green line is the evidence that the
  tests pass; they needn't run here as well. On red, run only the failing test here while you fix it.
- **An outside service**, such as SonarQube Cloud, earns its place when the language's own tools
  leave a gap that matters for this product. Many of Sonar's rules for JavaScript and TypeScript
  also come as an ESLint plugin (`eslint-plugin-sonarjs`), without an account. A service needs the
  user to sign up, so it is a proposal, with what it would find that nothing else does.
- **What it costs.** GitHub's standard machines are free for public repositories. A private one has
  a monthly allowance, and Windows and Mac machines use it up faster: keep the workflow short
  there, and tell the user before adding something heavy.

## Landing and reporting

- After a change to the product itself, wait for GitHub's result on that commit ("Checks") before
  you say it works, and fix red in the same session. Notes and Keeper files land without
  waiting. Nothing finished stays on a side branch.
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
