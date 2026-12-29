# Roadmap

The owner's goal is to become as strong a tournament player as possible. This app serves that by being a **post-session
training tool**: it reviews hands after play and turns them into study and practice. It never advises during a hand.

Everything below is a proposal to refine as each feature is built. Thresholds and weights are starting points: they live
in one config module so they're easy to tune, and changing them is the owner's call (see "Working agreement").

## 1. Who it's for

- **Games:** mostly multi-table tournaments (MTTs), $1 to $5 buy-ins, on CoinPoker.
- **Biggest leak (owner's view): reading opponents' hands.** Better hand reading improves folding decisions and value
  betting, so features that train it come first.
- **Model:** chip-based (chip EV, expected value measured in chips). There is no ICM (Independent Chip Model: adjusting
  for prize money) for now, because the hand histories contain no payouts, players remaining or finishing position.

## 2. Questions the app answers

1. How well did I play, regardless of the result?
2. What did my opponents have, and could I have worked it out?
3. Where am I losing chips, and is that improving?
4. Which hands should I study, and why?

## 3. Guardrails (apply to every feature)

- **Post-session only.** No live mode, screen capture or overlay on the poker client.
- **Grade decisions, never results.** Luck is separated out (see all-in EV, 5.3).
- **Transparent.** Every score shows its parts, the hands behind it, and how sure it is (sample size and confidence
  range: the band the true value probably falls in).
- **Honest limits.** There is no solver. Range models and flags are heuristics (rules of thumb), and the UI says so.
- **Privacy.** Anything sent to an AI or exported replaces opponent names with `Villain 1`, `Villain 2` and so on.
- **Engine/render split.** New logic goes in `src/engine/` as pure, unit-tested functions.

## 4. Decisions on record

- **Opponent database (5.10): the owner has decided to build it.** As the owner understands CoinPoker's policy, it bans
  trackers, HUDs (heads-up displays) and aggregated opponent databases, with penalties up to confiscation of account funds.
  The owner has not asked CoinPoker Support and accepts that risk. It stays private to the owner, post-session only, never
  shared between users, and behind a feature flag (a setting that switches it on or off).
- **Chip-based checks only** until payouts are entered by hand (a possible later addition).

## 5. Features

### 5.1 Copy for Claude (no backend)

A button on each hand that copies a text summary to paste into a chat: format, blinds, positions, stacks in big blinds,
action by street with bet sizes as % of pot, hero's cards and any shown cards, required equity for each call
(`call / (pot + call)`), SPR (stack-to-pot ratio: how much is behind compared with the pot), why the hand was flagged, and
the instruction "help me review this decision". Opponents are anonymised. Tested with fixed expected output for at least
three hand types.

### 5.2 Equity calculator

The base for most later features. Equity is the share of the pot a hand wins on average.

- **Done:** equity when all hands are known (`engine/equity.js`). Exact on the flop and turn (every runout); preflop
  uses 20,000 seeded Monte Carlo samples (random boards, repeatable per hand). Pots split into main and side pots. A
  fast 7-card evaluator, tested against `engine/cards.js` on 3,000 random hands.
- **Next:** equity against a range (the set of hands a player could hold), for the range model (5.6) and to score the
  quiz's painted ranges by equity.

### 5.3 All-in EV

**Done:** an **All-in EV** tab. For every all-in with cards still to come and every remaining player's cards shown, it
compares expected chips (equity × each pot, including side pots) with actual chips, and totals the difference as luck.
Heads-up and multiway. River all-ins are left out (no cards to come), and all-ins where an opponent mucked are listed as
skipped. Next: luck over time, once saved history exists (5.5).

### 5.4 Hand-reading trainer (targets the owner's main leak)

Uses showdown hands, where the opponent's cards are known, as an answer key.

- **Quiz (done):** replay a showdown hand street by street with villain's cards hidden. At each street, pick which
  hand categories villain could have. Preflop: big pair, small or medium pair, big aces and broadways, suited
  connectors and gappers, everything else. After the flop: strong (two pair or better using villain's cards), top pair
  or overpair, weaker pair, draw (flush draw or open-ended straight draw only), nothing. A made hand beats a draw.
- **Score (done):** 100 for the right category alone, less for each extra pick, 0 for a miss. Saved in `localStorage`
  with averages by street and the last 20 answers against the 20 before.
- **Settings (done):** two remembered checkboxes. **Advanced: paint the range** switches from categories to the
  13×13 grid, scored 100 × (1 − √share of live combos painted) if villain's hand is in the range, otherwise 0. **River
  only** asks once on the river (earlier streets are a replay) instead of every street. In advanced every-street mode,
  each street reports only in-range or not, the range carries over, and the hand is revealed after the river. In simple
  mode, a miss means finding the right category before moving on. Scores are kept per combination.
- **Copy for Claude on every answer (done):** the hand, the player's read and villain's real holding, with a request
  to explain the read. The in-app AI discussion (5.14) is the owner's goal for this.
- **Next:** scores by type of line (for example, "check-raise on the flop").
- **Review:** "what villains showed down with each line" across your own hands. This is a population summary (tendencies
  across all opponents), so it sits under the same feature flag as 5.10.
- Later: the quiz feeds the drill mode (5.8).

### 5.5 Saved history (in the browser first)

**Done.** Every analyzed upload is saved in IndexedDB (a database built into the browser) as raw hand text, keyed by
hand ID, and merged into the history the app opens on. Stats cards show a 95% confidence range (Wilson interval) and
sample size; each stat panel has a collapsible breakdown by stack depth (effective stack under 10, 10–20, 20–40, 40+
big blinds) and by position; a last-1,000 / last-5,000 window appears once more than 1,000 hands are saved.

- Luck and quiz trends over time: **done** (Trends tab, 5.16).
- Next: notes per hand.
- Cloud storage tied to the account comes later (5.12).

### 5.6 Range model

**Done** (`engine/rangeModel.js`): default preflop charts (open by position, limp, call an open, big blind defend,
3-bet, call a 3-bet, 4-bet, big blind check) built from hand strength and editable in a **Ranges** tab. Villain's range
comes from their last preflop action, then each postflop action re-weights holdings by hand category. Each Hero call in
the hand detail shows "you had ~X% vs their estimated range" (green when above the equity needed), estimated by sampling
when the hand is opened.

- **Done:** each hand's detail shows villain's estimated range as a heat map (brighter = more likely), one tab per
  street, with their actual hand outlined if it was shown. The advanced quiz compares your painted range with the model
  after you answer (the actual hand is shown only on the last street).
- Next (optional): adjust ranges per opponent, only if the opponent database is ever built.

### 5.7 Push/fold checks

**Done:** a **Push/fold** tab. Every spot at 15 big blinds or less (effective) where Hero was first in, or faced a
single shove, is checked against a Nash push/fold chart solved for that exact spot (stack, antes, blinds, players left
to act) by fictitious play over a precomputed 169×169 preflop equity table. Differences are listed with their cost in
big blinds (the EV given up against opponents playing the chart), and each spot's chart can be opened on the grid.
**ICM: done.** Paste a tournament's payout table from the lobby (for that tournament, or for every tournament with its
name) and each spot gets an ICM (Independent Chip Model) verdict in prize money next to the chip chart, with the prize
equity given up (`engine/icm.js`). Table-only ICM: the players at the table are the whole field, competing for the top
prizes.

- Next: flags in the hand table; ICM in the review queue and play-quality cost.

### 5.8 Drill mode and review queue

**Done:** a **Review queue** tab ranks every flagged hand (all stat flags, push/fold mistakes, and all-in swings of
10bb or more) by bb at stake × flag weight. Each hand can be marked reviewed, copied for Claude, or drilled: the hand
replays to the flagged decision and Hero picks an action. Push/fold drills are scored against the chart; others show
the facts (what Hero did, pot odds, the flag) and are self-marked. Drills come back after 1, 3, 7 and 21 days while
right, and after 1 day when wrong.

### 5.9 More flags and columns

**Done:**

- Target ranges for every percentage stat, per format (`engine/targets.js`): defaults for regular (common tournament
  ranges), turbo and hyper (estimates), none for satellite; an "Edit targets" panel under each stat grid saves your
  own ranges in this browser, with reset per stat or for the whole format. Too high is graded like too low.
- Required equity shown on every Hero call (and every fold facing a bet) in the hand detail.
- New flags with hand-table filters and review-queue reasons (`engine/moreFlags.js`): missed value (two pair or better
  with your own cards, river checked down or bet under 33% of the pot), raise-fold (20%+ of stack in on that street),
  committed fold (a third or more of the stack in), and bet sizing (postflop bets or raises under 25% or over 150% of
  the pot, all-ins excluded).
- Next: estimated equity against a range next to the required equity, once the range model (5.6) exists; and calling
  off light at low SPR.

### 5.10 Opponent database (optional, not built)

The owner's decision (2026-11-10): keep this optional and don't build it for now, because opponents only appear as IDs
and there's no easy way to get their names. If built, it comes last.

Private notes and stats per opponent (hands seen, VPIP (voluntarily put money in pot), PFR (preflop raise), 3-bet,
fold to c-bet (continuation bet), showdowns, tags), each with sample size and confidence. Shown only in post-session
review. Opponents are still anonymised in every export and AI prompt. Exports show opponents as IDs, not names, so this
depends on those IDs being stable (open question 1).

### 5.11 Bluff analysis

**Done:** a **Bluffs** tab over every loaded hand (`engine/bluffs.js`). Each Hero bet or raise after the flop is
classified by Hero's equity against the range that would call it (the range model, narrowed by the "call" weights):
value, thin value, semi-bluff or bluff. It reports the river bluff share against the balanced share `b / (p + 2b)` for
Hero's sizes, how often bluffs and semi-bluffs won straight away against the break-even fold rate `b / (p + b)`, the
result of hands with a bluff, average spot quality, and a list of every bluff with its conditions.

- Next: blockers (cards in Hero's hand that make villain's strong hands less likely) as a spot-quality condition.

### 5.12 Cloud history

**Built, off until the owner switches it on** (steps in `infra/README.md`). When signed in, hands and settings sync
automatically through `backend/sync` and `infra/history.tf`: API Gateway checks the Cognito token, a Lambda reads and
writes only `users/<the token's sub>/` in a private, versioned S3 bucket. Hands upload as batches of up to 500 (one
file each) after each analysis and, on a device's first sync, its existing history (minus anything it just
downloaded); each device downloads only batches it hasn't seen. Settings (quiz answers and settings, review queue,
targets, ranges) sync as one snapshot (`engine/sync.js`) on opening and when the page is hidden.

- Next: delete-from-account (today, Clear saved history clears this browser only).

### 5.13 Play-quality score

**Done:** a **Play quality** tab (`engine/quality.js`). Estimated mistake cost from push/fold deviations (exact),
calls with less estimated equity than needed and folds with more (after the flop, or preflop facing an all-in), and
losing bluffs in weak spots. Shown across saved history and per tournament, in bb per 100 hands and % of stack per 100
hands, split by stage (deep 40bb+, middle 15–40bb, short under 15bb), with the last 10 tournaments against the long-run
average and each tournament's three costliest decisions. No 1–10 rating (owner's choice).

- The trend over time is charted in the Trends tab (5.16).
- Next: "best decisions" alongside the costliest.

### 5.14 In-app AI discussion

**Built, off until the owner switches it on** (steps in `infra/README.md`). A **Discuss with Claude** button next to
every Copy for Claude button (hand table, quiz answers, review-queue drills) opens a side panel. The hand text goes to
our own API (`backend/chat`, `infra/chat.tf`): API Gateway verifies the Cognito token, a Lambda enforces daily limits
(free 3, "full" group 30) and a $10 monthly budget with email alerts at 50/80/100%, and calls Claude Opus 5.5 with the
hand cached in the system prompt and server-side refusal fallbacks on. The key lives in SSM Parameter Store.

- Next: a self-hosted model (Ollama on the owner's home-lab machine) as a second provider behind `CHAT_PROVIDER`. It
  needs the machine reachable from AWS (a tunnel) and will reason less well than Opus about poker; test it against
  the same hands before switching.
- Later: include the player's notes and stats in the context; save conversations.

### 5.15 Poker-themed redesign

**Done:** the name "Poker Performance Analytics" with a chip logo; a dark felt-table theme (green felt surfaces, gold
accents, a soft spotlight); cards drawn as white playing cards in a four-colour deck; and views grouped into three
sections (Results, Study, Settings), each remembering the view last used. Settings gains a Targets page with every
format's target editor.

### 5.16 Trends over time

**Done:** a **Trends** tab under Results (`engine/trends.js`, `render/trendChart.js`) with four charts, oldest on the
left, each with a hover tooltip and a table view:

- Play quality: bb lost to mistakes per 100 hands per tournament (dots), and pooled over the last 5 tournaments (line).
- All-in luck: running totals of expected and actual all-in results in bb; the gap is luck.
- Quiz accuracy: the average score of the last 20 answers after each answer, one quiz mode at a time.
- Key stats: any target stat per tournament and over the last 5, one format at a time, with the target range shaded.

### 5.17 Day journal

**Done:** a **Day journal** tab under Results (`engine/journal.js`). Rate each day (by tournament start) for how you
played and how your cards ran (Good / Average / Poor), and tick habit tags: well rested, tired, tilted, took breaks,
distracted, played late, alcohol, multiple games at once, plus your own. Below, the ratings and tags are compared with
play quality (bb lost to mistakes per 100 hands), all-in luck, and key stats for one format at a time, split by play
rating or by a tag (with / without).

### 5.18 Leak tracker

A Leaks page that looks across all saved hands and ranks what to work on, by measured cost from each decision onward.
The full spec, with the owner's decisions of 28 Dec 2026, is in [`LEAK_TRACKER_SPEC.md`](LEAK_TRACKER_SPEC.md); its
section 10 gives the build order. Logic lives in `src/engine/leaks/`.

**Done:** step 1 (c-bet and 3-bet chance counts, #50 and #51), step 3 (cost of a decision, `engine/leaks/cost.js`).
Step 2 (saved hands) was already built. Step 4: detector interface (one file per detector in
`engine/leaks/detectors/`), `weakCallOutsideBb`, `smallPairContinue`, and a plain **Leaks** tab under Study. Step 5:
luck adjustment (`engine/leaks/luck.js`), confidence (`confidence.js`), ranking (`leaks.js`), thresholds in
`config.js`. Step 6: the other four measured detectors, the two c-bet frequency detectors, trend and the Fixed
list. Step 7: focus on up to two pinned leaks (`engine/leaks/focus.js`), and page polish. All seven steps are done.

**After the spec (owner's request of 28 Dec 2026):** a **Biggest cost right now** panel beside "What to work on
first" (top three by recent bb lost alone), and a **Leaks over time** chart (`engine/leaks/progress.js`): one line per
leak, rolling over the last 1,000 hands, with spot counts and pin markers. Then an **Analyse biggest areas for
improvement** button (`engine/leaks/rules.js`, `engine/leaks/analyse.js`, `mode: 'analyse'` on the chat Lambda):
Claude suggests new leaks as rules the app checks on every hand; the user tracks the ones that hold up.

**Backlog:** export of saved hands.

## 6. Build order

Done: login and account creation (PR #3), Copy for Claude (#5), collapsible load panel (#6), hand-reading quiz (#7),
equity calculator and all-in EV (#9), saved history (#10), push/fold (#11), review queue and drills (#12), targets and
more flags (#13), AI chat, switched off until set up (#14), range model (#15), bluff analysis (#16), play quality (#17),
cloud history (#18), redesign (#19), range views (#20), trends (#21), ICM (#22), day journal.

Remaining, in order:

1. Leak tracker (5.18), steps 4 to 7 of its spec.
2. Opponent database (5.10): optional and not built, by the owner's choice; it would come last.

## 7. Working agreement

- When unsure about an approach, Claude stops and asks, with options and a recommendation (also in `CLAUDE.md`).
- One feature per branch and pull request, merged after CI passes. Conventional commit messages (`feat:`, `fix:`,
  `docs:` and so on).
- Every feature: pure logic in `src/engine/` with tests, a regression test for every bug, README updated when it ships.

## 8. Open questions

1. **Are opponent IDs stable?** Exports show opponents as an ID (like `7581a7d2`), not a screen name. If the same player
   keeps the same ID across hands and tournaments, the opponent database can key on it. If IDs change per table or
   tournament, it can't link hands to people.
2. **Volume.** Roughly how many tournaments or hands a week? This sets how quickly rolling stats become reliable.

## 9. Decisions to review

Choices made while building without the owner present. Each can be changed; say which.

- **All-in EV (5.3):** the tab covers every loaded hand, not just the selected tournaments. River all-ins are left out,
  since no cards are to come. Preflop all-ins use 20,000 random boards (about ±0.4%).
- **Saved history (5.5):** every tournament now starts selected (before, only the first one was), so the app opens on
  stats over your whole history. The built-in sample is never saved. The last-N window only appears once more than
  1,000 hands are saved. Breakdowns show VPIP, PFR, 3-bet, fold to 3-bet, c-bet, WTSD and bb won; other stats can be
  added. Hands are stored as raw text and parsed again on load, so parser fixes apply to old hands too.
- **Push/fold (5.7):** shown as its own tab (like all-in EV), not as tags in the hand table. Standard chart
  simplifications: chip EV, every player at the spot's effective stack, at most one caller, card removal ignored.
  "Shove" means putting in 95% or more of the stack; limps and smaller raises are skipped. Spots are solved at the
  stack rounded to 0.5bb. The equity table is 20,000 random boards per matchup (about ±0.35%; checked within 0.7% of
  high-precision values), built by
  `scripts/build-preflop-equity.mjs`.
- **Review queue (5.8):** ranking weights are judgement calls: expensive call and weak continue 1 × call size;
  push/fold mistake 5 × its EV cost; cheap fold 0.5 × pot; race 0.5 × chips in; missed 3-bet 0.3 × open size; all-in
  swing of 10bb+ 0.2 × swing. A hand's drill stops at its most important flagged decision (push/fold first, then
  expensive call, weak continue, cheap fold, missed 3-bet, race). Only push/fold drills are scored automatically;
  others are self-marked because there's no solver. Reviewed marks and drill schedules are kept in `localStorage`.
- **Targets and flags (5.9):** turbo and hyper target defaults are estimates (labelled so on the cards); grading
  allows a margin of a quarter of the range's width (at least 3 points) before "leak". Raise-fold needs 20% of the
  stack in on the street; committed fold needs a third of the stack in. New review-queue weights: raise-fold and
  committed fold 1 × chips in, missed value 0.5 × pot, sizing 0.2 × bet.
- **AI chat (5.14):** Opus 5.5 at low effort (keeps answers inside API Gateway's 30-second limit; chat-style review
  does well at low effort), max 2,000 output tokens per reply. Free tier 3 messages a day, "full" group 30, $10
  monthly budget estimated from token usage (the Console spend limit is the hard stop). Conversations aren't saved.
  Server-side refusal fallbacks are on (`fallbacks: "default"`), so a declined request is retried on another model.
  The "full" Cognito group is created even while the chat is off. The Anthropic SDK is pinned to 1.3.0 (18 days old
  at the time) rather than the newest release.
- **Range model (5.6):** default chart sizes: opens by players still to act behind the opener, named after the
  10-player seat: UTG (9 behind) 12%, UTG+1 13%, UTG+2 15%, MP 17%, MP+1 19%, HJ 23%, CO 29%, BTN 45%, SB 40%; limp 50% minus the top 10%; call an open 21% minus the top 7%; big blind defend 45% minus the top 7%;
  3-bet 7%; call a 3-bet 12% minus the top 3%; 4-bet 3%; big blind check 100% minus the top 10%. Hand strength order:
  equity vs a random hand, +2.5% suited, +1.5% connected, −2% pairs. Postflop weights (strong / top pair / weaker pair /
  draw / nothing): bet ≥60% pot 1/0.7/0.2/0.6/0.25, smaller bet 1/0.9/0.5/0.6/0.4, raise 1/0.5/0.1/0.5/0.2, call
  0.6/1/0.8/1/0.15, check 0.5/0.8/1/0.9/1. Shoves use the same charts as raises. Equity is against the player whose bet
  Hero called, even in multiway pots; 3,000 samples (about ±1%).
- **Bluff analysis (5.11):** equity is against the opponent who acted last on the street (or the first still in), with
  their range narrowed as if they call. River: value above 50%, bluff under 30%, thin between. Flop and turn: value above
  50%; a draw is a semi-bluff; a pair with 30%+ is thin; 30%+ with no pair or draw is a semi-bluff. "Won straight away"
  means every opponent folded to that bet. Verdicts: under-bluffing below half the balanced share, over-bluffing above
  1.25×. Spot quality conditions: heads-up, the opponent checked earlier on the street or checked without betting on
  the previous one, a draw (flop/turn), no showdown value (river), not all-in. 1,500 samples per flop/turn bet.
- **Play quality (5.13):** preflop calls and folds only count when facing an all-in (with betting still to come, raw
  equity overstates what a hand can win, so nearly every big-blind fold would look like a missed call); push/fold spots
  are counted by their chart cost only. Call and fold costs use the estimated range and ignore later streets (implied
  odds). A losing bluff costs bet × share of poor spot conditions, and only when the hand lost. Stages use the
  effective stack at the start of the hand.
- **Cloud history (5.12):** merging: quiz answers and reviewed marks are combined; for drills the further-along
  schedule wins; targets, ranges and quiz settings use a three-way merge against the last synced snapshot (if both
  devices changed one, the device syncing now wins). Clear saved history doesn't touch the account copy, and a cleared
  device doesn't re-download batches it had already seen. Old S3 versions are kept 30 days. Limits: 1,000 hands and
  3 MB per request, 5,000 batches per user.
- **Redesign (5.15):** four-colour deck (hearts red, diamonds blue, clubs green, spades black) on white cards, for
  quicker suit reading; grouping: Results = stats, day comparison, all-in EV, play quality; Study = review queue, quiz,
  bluffs, push/fold; Settings = ranges, targets. The repository and package keep their names.
- **Range views (5.6):** the hand detail shows the range of the opponent who bet or raised last on the chosen street
  (else the first opponent still in), from the end of that street. The quiz comparison reports how much of the model's
  weight your painted cells cover; it never grades you against the model.
- **Trends (5.16):** tournament charts use rolling windows of 5 tournaments, pooling their hands (so a short tournament
  weighs less) rather than averaging tournament values; quiz accuracy uses the last 20 answers. Play quality mixes
  formats (as its own tab does); stat trends never do. The luck chart's x-axis is all-in number, not date.
- **ICM (5.7):** table-only, as the owner chose: the table's players compete for the top prizes (one per player), as
  if it were the final table, so earlier in a tournament it overstates prize pressure (the UI says so). Opponents: the
  shover uses the chip-EV Nash range; callers use an ICM best reply to it (call when it's worth more prize money than
  folding). When Hero folds a shove spot, the big blind is assumed to collect the blinds and antes. Results are
  averaged by equity (no separate tie handling). Payouts sync per tournament between devices.
- **Day journal (5.17):** groups with fewer than 5 days are marked "few", and the "does your feel match" verdict waits
  until there are 5 Good and 5 Poor days. Measures are pooled over each group's hands (not averaged per day). Results
  (bb won) aren't compared, as asked; luck covers only all-ins with every hand shown, so it misses card-dead days.
  Ratings sync between devices per day.
- **Performance with large histories:** the hand table shows 200 hands at a time with a "Show more" button, and builds a
  hand's detail only when it's opened (5,000 hands had made 358,000 page elements; now about 3,400). Play-quality
  results are saved per hand in IndexedDB (a separate database, `pokerHandReviewCache`) and reused until the ranges or
  the scoring change, so later visits only work out new hands (24.6s to 0.3s on 5,000 test hands).
- **Loading and the background worker:** the site opens on a spinning-chip loading animation (still for anyone who has
  "reduce motion" turned on) until the saved history is shown. Play quality runs on a background worker
  (`src/workers/quality.worker.js`), which parses each hand from its saved text, so the page stays usable; browsers
  without workers fall back to working on the page.
- **Stat descriptions and 3-bet defense:** 3-bet defense was removed (it was just 100% minus fold to 3-bet, so it
  repeated that card). Targets you had saved for it are ignored. Clicking a stat card opens its description under the
  grid, one at a time per panel, rather than a pop-up over the cards, so it reads well on a phone.
- **Demo data:** "Try it with demo data" replaces the 4-hand sample with about 2,600 simulated hands (26 tournaments
  over 14 days, every format). Hero is given deliberate leaks (low 3-bet, high fold to c-bet, high WTSD, and calling some bets with weak pairs or high cards so the weak-call flag appears) so the demo
  shows red and gold targets and flags, not a perfect player. It's the same every time (fixed seed), dated up to
  today, never saved, and replaced by the player's own hands as soon as they load some.
- **Table positions and open charts by players behind:** open charts now follow how many players are still to act
  behind the opener, so a seat's chart changes with table size (6-player UTG uses the 5-behind chart, the same as a
  10-player MP+1). Defaults were retuned for this (UTG 14% → 12% at 10 players; a 7-player UTG is 17%). A chart you saved
  under the old meaning (e.g. "Open: UTG" meant every UTG) now applies only to seats with that many behind. The table size
  picked in Settings is remembered in this browser and not synced, as it's only a viewing choice. Heads-up, the button
  uses the button chart (45%), which is tighter than real heads-up play.
- **Loading animations:** every view that takes more than a moment shows the start-up screen's spinning chip with a
  progress bar, and does its work in roughly 30 ms slices so the page stays usable (longest freeze with 2,600 hands went
  from 22s to under 0.4s). The total time is the same; moving push/fold and all-in equity into the background worker
  would cut the wait further and is left for later. Push/fold charts are now worked out once for both the Push/fold tab
  and the Review queue.
- **Opening selection:** the page opens with no dates and no tournaments selected (asked for by the owner), so you pick
  the day to review first. With a single date in the history it starts selected, since there is nothing to choose. The
  Day comparison view keeps its own selection, which still starts with everything.
- **Flags next to their action:** every flag now records which of Hero's actions it is about, and the hand detail shows
  it under that action with a sentence on why. Coin flips point at Hero's last preflop raise or call (the one that put
  the stack in). Calling an all-in open no longer counts as a 3-bet chance (it can't be re-raised), so it no longer
  gets the "3-bet spot?" flag and no longer lowers the 3-bet stat.
- **Flag accuracy (from a reviewed three-way hand):**
  - _Equity against everyone still in._ "You had ~X%" and the play-quality score now estimate Hero's share of the pot
    against every opponent still in the hand, not only the bettor. Before the flop that means players who have already
    put chips in voluntarily; players still to act behind are left out. In the reviewed hand the turn estimate fell from
    about 24% (against the bettor) to about 9% (against both).
  - _Weak-call flag._ It stays quiet when Hero's call closes the action (nobody behind can raise) and needs 20% or
    less, or when a rough outs count covers the price with a 5-point margin for showdown value. Outs: 5 for a pair made
    with one hole card, 2 for an underpair, 3 per overcard, 9 for a flush draw, 8 for an open-ended straight draw
    (capped at 15), at 4% each on the flop and 2.2% on the turn. Gutshots are not counted.
  - _Play-quality score is unchanged in spirit:_ it still counts a call below the needed equity as a mistake even when
    the weak-call flag is quiet, because it measures raw equity, not implied odds.
  - _Missed 3-bet flag._ Only hands worth 3-betting are flagged: value hands 99+, AK, AQ, AJs, ATs, KQs, KJs and the
    usual bluffs A5s-A2s, KTs, K9s. Calling with anything else (T6s, small pairs, KQo) is a normal call or fold. The 3-bet
    stat itself still counts every chance.
- **Flag accuracy, second reviewed hand (K6 on a three-spade board, three-way):**
  - _Bets into several players are stronger._ A bet or raise into two or more opponents now keeps fewer weak hands
    in the bettor's estimated range (top pair 70%, weaker pairs and nothing 40%, draws 70%, strong hands all), on top
    of the usual narrowing. In the reviewed hand the flop and turn estimates fell to about 19%, below the price.
  - _Cheap river folds._ Not flagged when the river is the third or later card of its suit on the board, or puts three
    board cards within a straight's span, and Hero doesn't have that straight or flush. The river wording now asks
    whether they could have been bluffing often enough, not about outs.
  - _New "weak top pair" flag._ A postflop call with top pair and a kicker below a ten, when two or more opponents are
    still in or the board has three of a suit Hero doesn't hold. Being out of position isn't checked yet.
  - _Not flagged:_ the preflop small-blind flat call. The review said K6s there is a fold; a "small blind flat"
    flag would need its own rule for which hands to fold, left for later.
- **Flags from a limp-reraise review (A5o on the button), and position:**
  - _Called 3-bet flag._ Fires when Hero calls a re-raise (any second or later preflop raise, including a limp-reraise;
    not an all-in, which push/fold covers) with an offsuit hand a 3-bet range often dominates: A9o and worse, KTo and
    worse, QTo and worse. The note adds when Hero had under 50bb, when a player behind could still squeeze, and when
    Hero is out of position against the raiser. Jx offsuit and suited hands aren't included.
  - _Small iso raise flag._ A raise over limpers (when nobody has raised yet) below 3bb, plus 1bb per extra limper, plus
    1bb when Hero will be out of position against the limpers after the flop. All-ins are excluded.
  - _Position in the existing flags._ "Out of position" after the flop means Hero acted before the bettor on that
    street (checked to them), taken from seat order. Weak top pair now also fires heads-up when out of position. The
    weak-call margin is 2 points out of position instead of 5.
  - _Demo data._ The demo Hero now calls some 3-bets with weak offsuit aces and kings (half the time), so the new flag
    shows there.
  - _Coin-flip flags_ for a Hero put all-in by posting a blind now point at the post (they pointed at nothing before).
- **Cheap folds against estimated equity, and small blind flat calls:**
  - _Cheap fold flag._ A fold needing under 20% is flagged only if Hero's estimated equity against the range (the same
    range model as for calls, 1,000 random deals) beat the price by 5 points or more. A fold with about the equity it
    needed is a close decision and isn't flagged. The estimate needs the range charts, which load in the background:
    until they have, the flag falls back to the price alone, and the page redraws once they are ready (about half a
    second of work, once, for 2,600 hands). Each fold facing a bet now shows "you had ~X%" in the hand detail.
    Folding the small blind when nobody has raised is no longer a cheap fold (completing the blind isn't facing a bet);
    this alone took the demo's cheap folds from 121 to 52, and the equity check to 22.
  - _Small blind flat call flag._ Hero calls an open (the only raise so far, not all-in) from the small blind. It
    fires for every hand, as a habit prompt; the note says when the big blind is still behind, when the pot is already
    multiway, and when the hand was worth a 3-bet. Not flagged: the big blind's defends and calls from other seats.
- **Betting one pair on wet boards (from a reviewed AQ hand on Q-9-T-2-K):**
  - _Small bet with a pair._ A flop or turn bet (or raise) of 25–50% of the pot with one pair made with Hero's own
    cards, on a wet board: two-tone (two or more of a suit) or connected (three ranks within a straight's span). Under
    25% is left to the unusual-size flag. The note adds the SPR when it is under 5. Two pair and better aren't
    included, and the turn is almost always two-tone, so this flag is broad on purpose.
  - _River downgrade (tag "hand got worse")._ Hero had top pair or an overpair on the turn, still has that one pair on
    the river, the river put an overcard on the board or completed a flush or straight draw, and Hero bet.
  - _Thin value._ A river bet with one pair after one opponent called both the flop and the turn of a wet flop, unless
    the downgrade flag already covers it. It is rare in the demo (none), so it's tested on a made-up hand.
- **Calls below price (from a reviewed river call of an all-in, hand #307606100012):**
  - _Call below price flag._ Any Hero call where the estimated equity against everyone still in was below the equity
    the call needed is flagged, whatever the hand: two pair and sets included. After the flop every call facing a bet
    is checked; before the flop only calls of an all-in, because other preflop calls also buy position and later
    streets, which raw equity doesn't count. It can fire on the same call as the weak-call or weak top pair flags.
  - _All-ins narrow ranges._ A bet or raise that puts the player all-in now keeps all their strong hands, 40% of top
    pairs, 35% of draws, 15% of air and 10% of weaker pairs (a plain bet keeps more). These weights are judgment, not
    data; they are in `ACTION_WEIGHTS.shove` in `engine/rangeModel.js`.
  - _Paired boards._ Two pair counts as a strong hand only when both pairs use Hero's (or the opponent's) own cards.
    Kings and the board's eights is treated as top pair. This changes how ranges are narrowed and the hand-reading
    quiz's answers.
  - _Fewer deals for the hand detail._ The equity shown next to calls now uses 1,000 random deals (it used 3,000), so
    it matches the number the flag uses exactly. It can move a couple of points from before.
  - _No page freeze._ The estimates for every checked call and fold are worked out a slice at a time before the stats
    are drawn (about 0.8 seconds for 2,600 hands, with the page still responsive), instead of in one block.
  - _Play-quality scores_ are recalculated (version 5), since the range model changed.
- **Flop checks and turn bets (from a reviewed QJ hand on J-9-5 then K♥, #307606100084):**
  - _Checked top pair flag (tag "checked top pair")._ Hero made the last raise before the flop, then checked the flop
    with no bet in front, holding top pair with a ten-or-better kicker or an overpair, on a two-tone or connected flop.
    The note adds the SPR when it is under 5 but the flag doesn't require it. It fires heads-up and multiway, in and out
    of position. Weaker kickers are left out, since checking them for pot control is often fine. Flop only for now.
  - _Small bet with a pair, on the turn._ No longer fires when the turn made Hero's hand worse (for example top pair
    became second pair to an overcard) or completed a flush or straight Hero doesn't hold. A small bet is a sensible
    size there.
  - _Board words._ A board with three or more of a suit is now described as "three of a suit", not "two-tone". The
    board check always used the turn card; it only lacked a word for a flush already being possible.
- **Expensive calls checked against estimated equity (from a reviewed AKs call of a button shove, #307623700138):**
  - A call needing over 40% is now flagged only if Hero's estimated equity against the ranges still in was less than
    the price plus 5 points (the same margin as the cheap-fold flag). AKs at about 54% against 40% needed is no longer
    flagged. Until the range charts load, the price alone decides, as before.
  - Calls between the price and the price plus 5 points stay flagged as close decisions. Calls below the price get both
    this flag and "call below price".
  - Preflop expensive calls that aren't against an all-in are also estimated, against the raiser's chart range.
- **Commitment and 3-bet sizing (from a reviewed JJ hand: 3-bet to 4bb at 25bb, flop call, turn fold, #307623700148):**
  - _Committed fold, reworded as "close fold, big pot"._ Still only folds facing a bet with a third or more of the
    stack already in (the filter key stays `committed`), but now flagged only when the estimated equity was at least
    the price minus 5 points. The note no longer argues from chips already in (sunk cost); it compares the price with
    the estimate and asks whether their range had enough draws and bluffs. Until the range charts load, the price is
    shown alone and the fold is flagged as before. On the demo: 6 flagged.
  - _Small 3-bet flag._ A re-raise of a single open (neither all-in) to under 2.5× the open. Under 40bb the note
    suggests shoving; otherwise about 3× (more out of position). 4-bets aren't checked. The demo Hero now makes 30% of
    their 3-bets only 2× the open, so the flag shows there (12 in the demo).
  - _Call leaves SPR under 1._ A flop or turn call, not all-in, facing a bet that wasn't all-in, after which the
    smaller of Hero's and the bettor's stacks is less than the pot. Weight 1 in the review queue when Hero folded later
    in the hand (call-then-fold), 0.5 otherwise. It fires whether or not the call was right, as a prompt to decide
    all-in or fold on that street. On the demo: 26.
- **Thin hands played big (from a reviewed J9s hand: turn min-raise, 75% river bet with second pair, #312054500054):**
  - _Big bet, thin hand._ A river bet (not a raise) of 60% of the pot or more when Hero's hand is a weak pair (second
    pair or worse, made with Hero's own cards). Air is left out, since betting it is a bluff on purpose.
  - _Raised a medium pair._ A flop or turn raise of a single bet under half the pot, with a weak pair. The note adds how
    many players are still to act behind. Top pair and better aren't included.
  - _Raise sizes as multiples._ A postflop raise is now flagged as unusual when it is under 2.5× the bet (a min-raise
    is 2×) or adds over 150% of the pot, and is described that way ("min-raise", "raise 2.3×") instead of as a
    percentage of the pot. Bets keep the 25–150% rule.
  - _Drills point at the exact action._ Reasons for sizing, small bets, big thin bets and thin raises carry the action
    they flag, so a drill on a check-raise stops at the raise, not the check.
  - _Demo data._ The demo Hero now overplays medium hands 30% of the time (a big river bet, or a min-raise of a small
    flop or turn bet), so both flags show in the demo (8 and 2).
- **3-bet calls checked against the price (from a reviewed A7o call of a min-3-bet, #312177100001):** the "called
  3-bet" flag now needs a real price: a re-raise of at least 2.5× the raise before it, or a call needing over 25%
  equity. Against a min-3-bet (about 6-to-1) even an often-dominated hand has enough equity, especially in position.
  When there is no earlier raise to compare (a limp, then a raise and a re-raise), only the hand decides, as before.
- **Lambda runtime Node.js 24 (from AWS's Node.js 22 end-of-support notice, December 2026):** both Lambda functions
  move to `nodejs24.x` and the esbuild bundles target `node24`. This needs AWS provider 6.21 or later, so the provider
  constraint goes from `~> 5.0` to `~> 6.21` (locked at 6.75.0). `terraform validate` passes; the owner runs `init
-upgrade`, `plan` and `apply` (see `infra/README.md`, "Lambda runtime upgrades").
- **How 3-bet, c-bet and fold to c-bet count chances (from the owner's report that these three didn't match
  CoinPoker's own figures):** the rules now live in `src/engine/statChances.js`. A 3-bet chance is Hero's first action
  after the first raise, facing that one raise only, with chips to re-raise; hands Hero folded before the raise, 4-bet
  spots and opens Hero could only call all-in no longer count. A limp followed by a re-raise still counts as a 3-bet. A
  c-bet chance needs Hero to be the last preflop raiser, not all-in, and the flop checked to Hero. A fold to c-bet
  chance needs the first flop bet to come from the last preflop raiser, Hero not all-in, and no raise before Hero's
  turn; another player calling the bet before Hero still counts. On the owner's 8,236 hands: 3-bet 5.5% → 9.0%, c-bet
  29.3% → 37.4%, fold to c-bet 47.2% → 46.1%.
- **Leak tracker spec, step 1 (c-bet and 3-bet counts):** the spec's chance rules (section 8) already match
  `src/engine/statChances.js` after the fix above, so step 1 adds tests only, pinning the spec's wording at its edges:
  an open whose call needs exactly Hero's whole stack is not a 3-bet chance, one chip more is; a blind Hero already
  posted counts toward the call; and a c-bet chance needs Hero to act on the flop. One deliberate difference: the spec
  would count an all-in open smaller than Hero's stack as a 3-bet chance, but the app keeps leaving it out, because
  the opener can't respond to a re-raise, so it isn't the decision the 3-bet stat measures.
  Owner's decision (28 Dec 2026): keep it that way, and the spec's 3-bet reference figure is now 9.8% (195/1988).
- **Leak tracker cost (step 3):** "Measured cost vs folding" is bb collected minus bb put in from the decision onward.
  Chips handed back as an uncalled bet always come off the "put in from here" figure, since they belong to Hero's last
  bet or raise, which can't come before the decision. The Play quality figure is now labelled "Estimated mistake cost"
  so the two aren't confused.
- **Leak tracker page (step 4):** the Leaks tab sits under Study and opens on the format with the most hands; "All
  formats (blended)" is offered and labelled. A detector's `find` returns `{ street, index }` (the action's place in
  that street) rather than the spec's `{ handId, actionIndex }`, because actions are stored per street. Amounts are
  always in bb, whatever the bb/chips toggle says, since a total across blind levels only makes sense in bb.
  `smallPairContinue` stops at Hero's first fold and counts both calls and raises against a bet, including a raise of
  Hero's own bet. "See the hands" reuses the existing hand table, with each row tagged with its decision's cost.
- **Leak tracker luck, confidence and ranking (step 5):** luck is taken out of every all-in before the river where all
  remaining hands were shown, including multiway ones with side pots (the spec says heads-up), using the All-in EV
  tab's maths. Standard error uses the sample standard deviation (dividing by n − 1). A leak that has stopped losing
  over the recent window but still loses over all hands is listed under "Other losing spots", not ranked; the Fixed
  list and trends come in step 6. If every spot lost exactly the same amount (standard error 0) it counts as Likely.
  The recent window can be set to 1,000, 2,500 (default), 5,000 or all hands.
- **smallPairContinue and made hands (owner's fix, 28 Dec 2026):** a pair that makes a straight, flush or better with a
  hole card is no longer an underpair spot (55 on 8-6-4-7). The check compares Hero's best five cards with the
  board's own on the river, so a straight on the board that Hero's cards don't improve still counts. Once such a hand
  is made, later streets of that hand aren't checked. The Leaks table's last column is now "Cost per 100 hands",
  with losses negative.
- **Leak tracker step 6 (remaining detectors, trend, Fixed):** "top pair" and "one pair" mean Hero's best hand is
  exactly one pair: two pair or better is left out of `topPairCallRaise`, `topPairCallBigBet` and `onePairReraise`,
  and a pair only on the board doesn't count. One pair includes pocket pairs (over- or underpairs). In
  `topPairCallBigBet` the bet's size is measured against the pot before that bet. "No pair" for c-bets means neither
  hole card pairs the flop and no pocket pair; a paired flop still counts as no pair. Frequency detectors have a
  `measure(hands)` function instead of `find(hand)`. C-bet with no pair has no target yet, so it shows the rates
  only; overall c-bet uses the format's c-bet target (none in the blended view). Trend compares cost per 100 hands
  in the recent window with the hands before it, so it needs a window smaller than all hands. "Was Possible or
  Likely before" uses the same 20-spot minimum, so a leak needs 20 spots before the window to be called Fixed.
- **Leak tracker focus (step 7):** every measured detector now has a `chance(hand)`: the first time the spot came up
  in the hand, whatever Hero did. A hand "followed the plan" when the detector finds no mistake anywhere in it.
  "After each upload" is read as the latest day of play (by tournament start), so it works whether a day's hands came
  in one file or several and on any device; the panel also shows the count since the leak was picked (from that
  local date). Pins (`leakFocus.v1`) sync with the usual three-way merge. Polish: "1 spot" not "1 spots", shorter
  trend text.
- **Leak progress and biggest cost:** "Biggest cost right now" ranks by luck-adjusted bb lost per 100 hands over the
  recent window alone, with no confidence weighting and no minimum spots, so a rare leak with one big loss can show
  there; its confidence is printed beside it. The chart has one point per day of play (by tournament start), each the
  last 1,000 hands up to that day (`progressWindow` in `config.js`), so every point covers the same number of hands;
  days before 1,000 hands are left out. By default it draws the priorities, the biggest costs and pinned leaks;
  buttons above it turn other leaks on or off. Each leak keeps one colour. A pin marker sits on the first day on or
  after the pin date.
- **Staying signed in (2026-12-28).** The login is kept in `localStorage` with Cognito's refresh token, so it is
  shared by every tab, survives closing the browser and renews itself in the background every hour, for up to 30 days
  (`refresh_token_validity` in `infra/auth.tf`). Before, it sat in `sessionStorage` and ended after an hour or when the
  tab closed, so the header said "Sign in" while you felt signed in. The cost: a script injected into the page could
  read the refresh token. The site loads no third-party scripts and escapes what it shows. The alternative, staying in
  `sessionStorage` with refresh, keeps the per-tab sign-in.
- **Analyse biggest areas for improvement (2026-12-28).** It runs on the existing chat Lambda (`mode: 'analyse'`), so
  no new AWS resources: the same login, monthly budget and spend alerts, with its own daily limit (1 a day on a free
  account, 3 on the full tier; `FREE_DAILY_ANALYSES`, `FULL_DAILY_ANALYSES`). Claude gets the leak table, stats and up
  to 30 hands (the 20 biggest losses where Hero put chips in, plus 10 spread over time), about 60,000 characters, and
  answers in a fixed JSON shape (structured outputs). Each rule is checked again in the browser and measured on every
  hand of the format on screen with the usual cost, luck adjustment and confidence. A suggestion "holds up" when it is
  losing with Possible or Likely confidence. Rules can only describe decisions where folding was an option (any
  preflop action, postflop only facing a bet), because the cost is measured against folding; anything else is an idea
  to study. The latest analysis and the tracked rules are saved under `aiLeaks.v1` and synced. The request has to
  finish inside API Gateway's 30 seconds; if it times out, the next step is to run it in the background and poll.
- **Analyse: rules must match their description (2026-12-29).** The owner's first run showed a suggestion about
  calling river raises after a small bet of Hero's, measured with a rule that left out the small bet, so it measured all
  river calls with a pair and showed a profit. Rules gained `heroBetFirst` and `heroBetShare` (Hero's own earlier bet
  on the street and its size), and the prompt now tells Claude the rule must match the title exactly or be an idea,
  and that the sample is weighted to big losses, so a few big losing pots don't make a leak.
- **Analyse: every preflop decision counts (2026-12-29).** Preflop rules used to look only at Hero's first decision,
  so "calling a 3-bet" missed every hand where Hero opened and then called the 3-bet (the common case), and the owner's
  first run showed 5 and 6 spots over 4,277 regular hands. Now any preflop decision of Hero's can match;
  `raisesBefore` counts every raise before it, Hero's own included (facing a 3-bet = 2), and `heroBetFirst` works
  preflop too (Hero opened or 3-bet earlier).
- **Leaks: recent window bigger than the format (2026-12-29).** A recent window at least as big as the format's hands
  (for example 5,000 picked in the blended view, then Regular with 4,277) left nothing earlier to compare with, so every
  trend said "Too few to compare". Such a window now counts as All hands, the buttons larger than the format are
  hidden, and the trend says "No earlier hands" when there is nothing to compare with.
