# Poker Performance Analytics

A post-session training tool for CoinPoker tournament players: load your hand
histories and get your real frequencies, the spots worth studying, and practice to fix
them. The app is organised in three sections:

- **Results:** stats with confidence ranges and targets, the hand table with flags, a
  day-by-day comparison, all-in EV and a play-quality score.
- **Study:** a ranked review queue with spaced-repetition drills, a hand-reading quiz,
  bluff analysis and push/fold checks.
- **Settings:** the range charts behind the estimates, and stat targets.

Everything is computed in the browser and hands are saved there. Optional extras
(login, cloud history, an AI chat) need the AWS setup in `infra/`.

Live: <https://d168sqg7uqysns.cloudfront.net>

This started as a single 1900-line HTML file with an inline `<script>` block. This
repo is that tool rebuilt as a normal, testable, CI/CD'd web project, partly as a
genuine improvement to the tool and partly as a self-contained exercise in the parts
of software delivery that don't show up when you're just writing a script for
yourself: module boundaries, a real test suite, linting/formatting enforced in CI, and
infrastructure-as-code for hosting.

## Using it

1. Load hands: upload one or more `.txt`/`.log` exports, drag files onto the text box,
   or paste text and click **Analyze hands**. No hands of your own? **Try it with demo
   data** shows about 2,600 made-up hands from 26 tournaments over two weeks (regular,
   turbo, hyper and satellite), so every view has something in it. See "Demo data" below.
   Once the hands are analyzed, the load panel shrinks to a one-line summary so the
   results get the full width; **Add more hands** opens it again.
   Every upload is saved in this browser and merged with what you loaded before, so the
   app opens straight into your whole history next time. Loading the same file twice
   changes nothing (hands are matched by hand number), and the demo data is never saved.
   **Clear saved history** deletes it from this browser. If the site has cloud history
   set up and you're signed in, your hands and settings also sync to your account, so
   they appear on every device you sign in on.
2. Pick what to look at. The page opens with nothing selected: pick a date (or **All
   dates**), then one or more of that day's tournaments (or **All tournaments**), which
   are listed by format. If every hand is from one day, that date starts selected. With
   more than 1,000 hands saved you can also limit the stats to your last 1,000 (or 5,000)
   hands. If the hands span more than one day, you also get a **Day comparison** view.
3. Switch every amount between big blinds and chips with the **BB / Chips** toggle in
   the top corner.

### What you get

- **Stats, one panel per format:** VPIP, PFR, 3-bet, fold to 3-bet, c-bet, fold to
  c-bet, check-raise, WTSD, W$SD and aggression factor. Formats (regular, turbo, hyper,
  satellite) are classified from the tournament name and kept separate, because correct
  strategy differs too much between them to blend the numbers.
- **What each stat means:** click a stat card (or tab to it and press Enter) to open a
  description under the grid: the full name behind the letters (WTSD is "went to
  showdown"), exactly how it's counted, how to read a high or low number, and the target.
  Click the card again to close it. The wording lives in `src/engine/statInfo.js`.
- **How reliable each stat is:** every stat card shows a 95% confidence range and its
  sample, e.g. "likely 6–24% · 50 chances": the band your true rate most likely sits
  in. Small samples give wide ranges, so a red number from a handful of chances
  shouldn't worry you yet.
- **Breakdown by stack depth and position:** under each stat panel, VPIP, PFR, 3-bet,
  fold to 3-bet, c-bet, WTSD and bb won split by effective stack (under 10, 10–20,
  20–40 and 40+ big blinds) and by your seat.
- **Targets:** every stat card is graded against a target range for its format: green
  inside it, gold just outside, red well outside (too high counts as much as too low).
  Regular uses common tournament ranges; turbo and hyper are estimates and say so;
  satellites have none. **Edit targets** under each stat panel sets your own ranges,
  saved in this browser.
- **More flags:** missed value (two pair or better checked down on the river, or bet
  under a third of the pot), raise-fold (raising, then folding to a re-raise with 20%+
  of your stack in), close folds in big pots (folding facing a bet with a third or more of your stack in, when
  your estimated equity was close to the price or above it; the chips already in don't count)
  and unusual bet sizes (bets under 25% or over 150% of the pot after the flop, and raises under
  2.5× the bet, a min-raise being 2×), each with a
  hand-table filter. Every call in the hand detail shows the equity it needed, and each street shows the pot as it started (plus the final pot under Result).
- **Where each flag points:** the hand table shows each flag's short name (e.g. "missed
  value?"; hover for why). Open the hand and the flagged action is
  marked with a red bar, with the flag (now naming the street) and a sentence on why it
  was flagged right under it, e.g. "You checked the river holding two pair. A bet could have been called by
  worse hands." The wording lives in `src/engine/handFlags.js`.
- **Copy for Claude:** open any hand and click **Copy for Claude** to copy it as text for
  a chat with an AI. It includes positions, stacks and every action in big blinds, bet
  sizes as % of pot, the equity each of your calls needed, SPR (stack-to-pot ratio) on
  the flop, your made hand on each street, and why the app flagged it. Opponents are
  renamed Villain 1, 2 and so on, and shown cards come after the action so the review
  starts from ranges. The text only goes to your clipboard; nothing is sent anywhere.
- **Hand-reading quiz:** the **Hand-reading quiz** tab replays every loaded hand where an
  opponent showed cards, with their cards hidden. Two checkboxes, both remembered, set how
  it works:
  - **Advanced: paint the range** switches from ticking categories (five starting-hand
    groups preflop; strong, top pair, weaker pair, draw or nothing after the flop) to
    painting their range on the 13×13 starting-hand grid. Categories score 100 for the
    right one alone, less the more you tick, and 0 for a miss; after a miss you must find
    the right category before moving on. The grid scores 100 × (1 − √share painted) if
    their hand is in your range (about 83 for 3% of hands, 68 for 10%, 50 for 25%) and 0
    if not.
  - **River only** asks once on the river, with the earlier streets as a replay. Otherwise
    it asks on every street; with the grid, each street says only whether their hand was
    in your range and your range carries over, and where their hand was is shown after the
    river.

  Every answer has a **Copy for Claude** button that copies the hand, your read and their
  real hand to go over in a chat. A finished hand shows a street-by-street recap, plus a
  lesson if you missed. Scores are saved in this browser, separately for each combination
  of settings.

- **All-in EV:** the **All-in EV** tab lists every all-in with cards still to come where
  every remaining player's cards were shown. It gives your equity (how often you'd win
  over every possible runout), the result that equity is worth on average (expected
  value), what actually happened, and the difference (luck), totalled across the loaded
  hands. Multiway all-ins are split into a main pot and side pots. Flop and turn
  all-ins are exact; preflop ones (marked ≈) are estimated from 20,000 random boards,
  accurate to about half a percent. All-ins where an opponent mucked are listed as
  skipped.
- **Push/fold:** the **Push/fold** tab checks every hand at 15 big blinds or less
  (effective) where you were first in, or facing a single shove. Each spot gets its own
  Nash push/fold chart (the game-theory shoving and calling ranges) for that stack, those
  antes and that number of players left to act. Differences are listed costliest first,
  with the expected value you gave up in big blinds; click a row to see the chart. The
  charts assume chip value only (no prize-money effects), equal stacks and at most one
  caller, so near the bubble or at a final table tighter play can be right.
- **Review queue and drills:** the **Review queue** tab ranks every flagged hand in your
  history by the big blinds at stake and how serious the flag is. Each hand can be
  marked reviewed, copied for Claude, or drilled: the hand replays to the flagged
  decision and you choose again. Push/fold drills are scored against the chart; other
  spots show what you did, the pot odds and the flag, and you mark yourself. Drilled
  hands come back after 1, 3, 7 and 21 days while you keep getting them right, and
  after 1 day when you don't.
- **Leaks (Study > Leaks):** looks across every saved hand of one format for common
  mistakes, each found by its own rule: calling a raise with a weak hand outside the big
  blind or a low offsuit hand in it, continuing against a bet with 22-66 as an underpair,
  calling a raise or a big bet with top pair, and re-raising with one pair. Each leak also
  shows a trend (Improving, Getting worse or No clear change, comparing your recent hands
  with the ones before), and a leak that lost before but breaks even recently moves to a
  **Fixed** list. C-bet frequencies (overall against your target, and when the flop
  misses you, by position) are listed apart as "cost not measurable". **Focus on this**
  pins up to two leaks; the Focus panel then shows, for your latest day of play and since
  you picked them, how often the spot came up and how often you followed the plan
  ("4 chances, followed the plan 3 times"). Pins are saved in the browser and synced when
  signed in. For each it lists the
  spots, how many won and lost, and the **Measured cost vs folding**: what you got back
  at the end of the hand minus what you put in from that decision on, so chips already
  in the pot don't count against the decision. **See the hands** opens them in the usual
  hand table, biggest loss first, with the wins too. Each leak shows an **Actual** and a
  **Luck-adjusted** figure: when you were all-in before the river and every hand was shown,
  the luck-adjusted one uses your equity share of the pot instead of what the runout gave
  you. Each leak gets a confidence label from its average result and standard error
  (Collecting under 20 spots, Not a leak, Unproven, Possible, Likely), and up to three are
  shown first as **What to work on first**, ranked by luck-adjusted cost per 100 hands over
  your recent hands (2,500 by default) times a confidence weight. "Compared with folding"
  doesn't prove the play was best, and "Likely" isn't proof.
  Beside them, **Biggest cost right now** lists the top three by recent bb lost alone,
  whatever the confidence. **Leaks over time** draws one line per leak: each point is a
  day you played, showing the luck-adjusted result per 100 hands over your last 1,000
  hands, with the number of spots behind it in the tooltip and table, and a dashed line
  where you pinned a leak.
  **Analyse biggest areas for improvement** (when the AI chat is set up, signed in) sends
  your leak table, stats and a sample of hands, opponents shown as Villain, to Claude
  through the app's own API, and gets back possible new leaks, each written as a rule.
  The app checks every rule on all your hands in that format and shows its cost and
  confidence; you choose which to track, and tracked ones join the ranking, tables and
  chart. Ideas the app can't measure (bet sizing, reads) are marked as ideas to study.
  It has a small daily limit, since each run costs money on the API account.
- **Discuss with Claude (optional):** when the site is set up for it (see
  `infra/README.md`), a **Discuss with Claude** button next to every Copy for Claude
  button opens a chat about that hand inside the app. You need to be signed in; free
  accounts get 3 messages a day. The hand is sent to the app's own API, not straight
  to Anthropic from your browser, and opponents are still anonymised.
- **Range model:** each of your calls in the hand detail also shows your estimated
  equity against the bettor's likely range ("you had ~39% vs their estimated range"),
  green when it beat the equity the call needed. Folds facing a bet get the same estimate,
  green unless it beat the price by 5 points or more. In a pot with more than one opponent
  left, it's your share against all of them ("vs 2 opponents' estimated ranges"), since
  one range would overstate your chances. A bet or raise into two or more players
  counts as stronger than one into a single player, and an all-in counts as stronger still.
  Two pair that uses a pair on the board (kings and the board's eights) counts as one
  pair, since many hands that bet beat it. The range comes from editable preflop
  charts (the **Ranges** tab), narrowed by what the player did after the flop. It's an
  estimate, not a solver.
- **Table positions (Settings > Ranges):** a picture of the table for 2 to 10 players
  names every seat (UTG = under the gun, HJ = hijack, CO = cutoff, BTN = button, SB/BB =
  small and big blind), numbers the order of action before the flop, and explains each
  seat when tapped. Tapping a seat opens its opening-range chart below. Opening ranges
  depend on how many players are still to act behind you, not the seat's name, so UTG
  opens 12% of hands at 10 players but about 20% at 6. Change the table size to see the
  matrix change.
- **Villain's estimated range:** each hand's detail shows a heat map of the main opponent's
  likely hands street by street (an estimate from the range model), with their real hand outlined
  when it was shown. In the advanced quiz, your painted range is compared with the same estimate.
- **Bluffs:** the **Bluffs** tab classifies each of your bets after the flop as value,
  thin value, semi-bluff or bluff from your estimated equity against the range that
  would call. It shows your river bluff share against the balanced share for your bet
  sizes (bluffs should be b ÷ (p + 2b) of river bets: 25% at half pot), how often your
  bluffs won straight away against the break-even fold rate (b ÷ (p + b): 33% at half
  pot), and a list of every bluff with the conditions it had (heads-up, opponent showed
  weakness, a draw as backup, no showdown value, chips behind). Estimates, not solver
  output, and they need many hands to settle.
- **Play quality:** the **Play quality** tab estimates what your mistakes cost: push/fold
  deviations (exact against the chart), calls with less equity than they needed and folds
  with more (against the estimated range), and losing bluffs in weak spots. It shows big
  blinds lost per 100 hands and % of your stack per 100 hands, by stage (deep, middle,
  short), across your history and per tournament, with your last 10 tournaments against
  your average and each tournament's costliest decisions. Lower is better, and it judges
  decisions, never results.
- **Trends:** the **Trends** tab (under Results) charts your history over time: play
  quality per tournament and over your last 5, all-in luck (expected against actual
  results), quiz accuracy over your last 20 answers per mode, and any key stat per
  format with its target range shaded. Hover a point for details, or open each chart
  as a table.
- **ICM on push/fold:** in the **Push/fold** tab, paste a tournament's payout table from
  the CoinPoker lobby (one place per line, e.g. `1st ₮125.00`, `4-6 ₮20.00`, or
  percentages). Each spot then shows the ICM (Independent Chip Model: prize-money
  equity) verdict next to the chip chart, and what a different choice gave up in prize
  money. The players at your table are treated as the whole field, so it's exact at a
  final table and too cautious earlier.
- **Day journal:** in the **Day journal** tab (under Results), rate each day for how you
  played and how your cards ran (Good / Average / Poor) and tick habit tags (tired, took
  breaks, multiple games at once and so on, or your own). The tab compares your ratings
  with measured play quality and all-in luck, shows which habits go with your better
  days, and compares your key stats on good and poor days, one format at a time.
- **Large histories:** the hand table shows 200 hands at a time ("Show more" adds the next
  200), and play-quality results are saved in the browser, so only new hands are worked
  out on later visits. That work runs on a background worker (a separate thread), so the
  page stays usable while it runs.
- **Stack-impact chart:** bb or chips won and lost on each hand, in time order.
- **Hand table**, with these filters:

  | Filter                    | Shows                                                                                                                                                                                                                  |
  | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Went to showdown          | Hands that reached a real showdown                                                                                                                                                                                     |
  | Flagged calls             | Calls where the pot odds required more than 40% equity, unless your estimated equity beat that by 5 points or more                                                                                                     |
  | Possibly should've folded | Calls with no pair, or a pair below the board's second-highest card, unless rough outs (plus a margin) cover the price (a smaller margin out of position) or the call closes the action at 20% or less                 |
  | Calls below price         | Calls where your estimated equity against everyone still in was less than the call needed, whatever your hand (preflop, only calls of an all-in). Shows once the range charts load                                     |
  | Weak top pair             | Calls with top pair and a kicker below a ten, against two or more opponents, on a board with three of a suit you don't hold, or out of position                                                                        |
  | Flagged folds             | Folds where you needed under 20% equity to continue, unless your estimated equity against their range was within 5 points of that (a close fold), or the river completed a flush or straight draw you don't have       |
  | Missed 3-bet spots        | Hands worth 3-betting (99+, AK, AQ, AJs, ATs, KQs, KJs, A5s-A2s, KTs, K9s) where you only called an open                                                                                                               |
  | Called 3-bets             | Re-raises (2.5× the raise or more, or needing over 25%) called with an offsuit hand a 3-bet range often dominates (A9o, KTo, QTo and worse), noting a short stack, a possible squeeze behind, or being out of position |
  | Small blind flat calls    | Opens you called from the small blind, where re-raising or folding is usually better                                                                                                                                   |
  | Checked top pair          | Flops where you raised preflop, then checked top pair (ten-or-better kicker) or an overpair on a two-tone or connected board (SPR noted when under 5)                                                                  |
  | Small 3-bets              | Re-raises to under 2.5× the open (not all-in); under 40bb the note suggests shoving                                                                                                                                    |
  | Calls leaving SPR under 1 | Flop and turn calls after which less than a pot is left to bet, so the spot was all-in or fold                                                                                                                         |
  | Big bets, thin hands      | River bets of 60% of the pot or more with second pair or worse, which turn showdown value into a bluff                                                                                                                 |
  | Raised a medium pair      | Flop and turn raises of a bet under half the pot with second pair or worse, noting players still to act behind                                                                                                         |
  | Small bets with a pair    | Flop and turn bets of 25–50% of the pot with one pair on a two-tone or connected board (SPR noted when under 5), except on a turn that made your hand worse or completed a flush or straight                           |
  | River downgrades          | River bets with one pair after your turn top pair got worse (an overcard, or a flush or straight draw got there)                                                                                                       |
  | Thin value                | River bets with one pair after an opponent called the flop and turn of a draw-heavy board                                                                                                                              |
  | Small iso raises          | Raises over limpers under 3bb, plus 1bb per extra limper and 1bb more out of position                                                                                                                                  |
  | Coin flips / races        | Preflop all-in style spots that showed down as a flip or dominated pair                                                                                                                                                |

### Limits

- **Flags are prompts for review, not verdicts.** Frequencies and pot-odds math come
  straight from the parsed actions. Equity is only calculated when every player's cards
  are known (all-in EV); there is no solver and no model of what villain holds, so
  hand-strength flags are pattern-based.
- **Multiway postflop spots** are tracked less precisely for c-bet and check-raise.
- **Race detection** only sees hands that reached showdown, and compares ranks only, so
  it misses some real races.
- **Input format:** the parser targets CoinPoker's NLH tournament export, with the
  player labeled `Hero`. Hand blocks must start with `CoinPoker Hand #`; see
  [`src/sample-hand.js`](src/sample-hand.js) for a full example. Hands with no
  tournament line fall into an "Unknown tournament" group.

### Accounts and privacy

Signing in is optional, and the analyzer works the same without an account. **Create
account** and **Sign in** (top right) go to login pages run by Amazon Cognito, so this
site never sees your password. An account currently holds only your email address:
saving hand histories to it is the next step on the roadmap.

Hand histories are read locally in the page and are never uploaded. They are saved in
this browser's IndexedDB (a database built into the browser, on this device only) so
your history is there next time; **Clear saved history** deletes them. Other browser
storage holds the login session in `localStorage` (shared by your tabs; it renews itself
while you use the site and ends when you sign out or after 30 days away) and your quiz answers and settings in `localStorage`
until you press **Reset**. If the site has cloud history set up and you're signed in, your saved hands and settings
are also stored in your account (a private folder in the app's AWS storage) so they're on
every device. If you use **Discuss with Claude**, that hand's text (opponents anonymised) and your
messages are sent through the app's API to Anthropic to answer; nothing else is. There is
no analytics. The other external
requests are the web fonts, loaded from Google Fonts, and the Cognito login itself.

## Running it locally

Requires Node 22.13+ or 24 (the versions both `vitest` and `eslint` support). CI runs
on 24.

```bash
npm install
npm run dev
```

The sign-in buttons only appear when the build knows which Cognito user pool to use.
To try login locally, copy `.env.example` to `.env.local` and fill in the two values
from `terraform output` in `infra/`.

| Command                | What it does                            |
| ---------------------- | --------------------------------------- |
| `npm run dev`          | Dev server with hot reload              |
| `npm test`             | Run the test suite once (Vitest)        |
| `npm run test:watch`   | Run tests in watch mode                 |
| `npm run lint`         | ESLint                                  |
| `npm run format`       | Format everything with Prettier         |
| `npm run format:check` | Check formatting without changing files |
| `npm run build`        | Production build to `dist/`             |
| `npm run preview`      | Serve the production build locally      |

## Architecture

The app is split into two layers: pure calculation (`src/engine/`) and DOM rendering
(`src/render/`), plus a small shared UI-state module and the entry point.

```
src/
  engine/
    cards.js       5-card hand evaluator (straights, flushes, etc.) - no deps
    parser.js      hand-history text -> structured hand objects - no deps
    positions.js   seat number -> position label (UTG/HJ/CO/BTN/...) - no deps
    format.js      tournament name -> format (regular/turbo/hyper/satellite) - no deps
    races.js       preflop coinflip/dominated-pair heuristic - depends on cards.js
    grouping.js    group hands by tournament, sort/date by real timestamp - depends on format.js
    stats.js       the big Hero-stat aggregator (VPIP, PFR, 3-bet, c-bet, WTSD, ...) - depends on cards.js, races.js
    leaks/         leak tracker: cost.js (cost of one decision), leaks.js (runs every file in
                   detectors/), spots.js (helpers detectors share), detectors/ (one file per leak)
  render/
    format.js, chart.js, statGrid.js, table.js, dayCompare.js, results.js, account.js
    (DOM string-building and event binding; results.js is the stateful orchestrator)
  auth/
    oauth.js       OAuth + PKCE helpers: login URLs, token request, JWT decoding - pure, tested
    session.js     redirects to Cognito, token exchange and refresh
  state.js         tiny shared UI state (display mode, current rerender fn)
  main.js          entry point - wires file input, demo-data button, unit toggle, analyze button
```

The engine modules have no DOM dependency and are exercised directly by the test
suite; nothing under `engine/` imports anything from `render/`. This was worth doing
even for a single-user tool because it's the difference between "did I break the
straight detector" being answerable by `npm test` in under a second, versus by
clicking through the UI by hand after every change.

## Demo data

`src/engine/demoHands.js` is a small poker simulator, not a copy of real hands. Each
made-up tournament seats Hero at a 7-max table of made-up opponents with one of four
styles (tight, solid, loose-aggressive, "fish"), shuffles real decks, raises the blinds
on a schedule, and plays every hand to the end with real side pots and showdowns.
Its output is the same text as a CoinPoker export, so it goes through the normal parser.
Hero plays a mostly solid style with a few deliberate leaks (re-raises too rarely, folds
to flop bets too often, calls down too much), so the targets and flags have something to
point at. A seeded random number generator makes it the same every time, and the last
day is always today. Tests (`tests/demoHands.test.js`) check that every pot adds up chip
for chip and that Hero's stack carries correctly from hand to hand. The demo code loads
only when the button is clicked.

## Testing

Vitest, tests across the engine layer and the auth helpers: hand evaluation edge cases (wheel straights,
kicker comparisons), hand-history parsing, tournament format classification, position
labeling across table sizes, the stat aggregator, and the login URL/PKCE/token helpers
(including the official PKCE test vector). `tests/grouping.test.js` exists
specifically to pin down two bugs found while using the tool on real data - see below.

## CI/CD

- **`.github/workflows/ci.yml`** - runs on every push/PR to `main`: lint, format
  check, test, build. To make this a hard gate on merging, mark it as a required
  status check in GitHub's branch protection settings for `main`.
- **`.github/workflows/deploy.yml`** - runs on push to `main`: same checks, then
  builds and syncs `dist/` to S3 and invalidates the CloudFront cache. Authenticates
  to AWS via OIDC - GitHub issues a short-lived identity token, AWS exchanges it for
  temporary credentials scoped to one IAM role, no long-lived AWS access keys are
  stored in GitHub at all.

## Hosting

Static site on S3 + CloudFront, provisioned with Terraform - see
[`infra/README.md`](infra/README.md) for the full writeup and setup steps. Short
version of why:

- The entire app is static HTML/CSS/JS with no server-side logic or persistence (yet
  - see Roadmap below), so a static host is the right fit; running a server (EC2, a
    container, a homelab box) to serve unchanging files would just be more to patch,
    monitor, and pay for.
- S3 + CloudFront is close to free for a low-traffic personal project (CloudFront's
  first 1TB/month and 10M requests/month are permanently free, not a trial), scales
  without any capacity planning, and is a pairing that comes up constantly in real
  job/interview contexts - which made it a better portfolio choice than a homelab
  setup that wouldn't transfer as directly, or a PaaS (Netlify/Vercel/GitHub Pages)
  that would have been faster to set up but wouldn't exercise IAM/OIDC, bucket
  policies, or CDN configuration.
- Terraform (rather than clicking through the AWS console) makes the whole
  infrastructure reviewable in a PR, reproducible, and destroyable in one command -
  also a genuinely standard practice, not just a resume line.

## Engineering notes: two real bugs found while using this on my own data

Both of these were caught by noticing a discrepancy between what the tool said and
what I remembered actually happening at the table, not by code review - which is
itself the reason they're worth writing up: the fix mattered, but so did the process
of tracing "this number looks wrong" back to a root cause.

### 1. Recurring tournaments with the same name were merged together

CoinPoker runs the same named tournament (e.g. "Midnight Grand Prix") repeatedly -
each run is a separate tournament with its own ID, but the same display name. The
original grouping logic grouped hands by tournament **name** only:

```js
const key = h.tourney; // BUG: different runs of the same-named tournament collide
```

This silently merged hands from unrelated runs of the same tournament into one
combined total - so a tournament's stats (buy-in, result, bb won) reflected multiple
separate games mashed together, not the one game being looked at. It surfaced as a
user-facing contradiction: a specific tournament's bb-won figure looked implausibly
high for a tournament the player didn't cash in.

Fix: group by name **and** tournament ID together, with a display-time
disambiguation label (the start date) when more than one group shares a name:

```js
const key = name + '::' + (h.tourneyId || '');
```

Regression test in `tests/grouping.test.js` constructs four hands across three
tournament IDs sharing one name and asserts three separate groups come out, with
hands correctly partitioned by ID even when the ID ordering doesn't match hand order.

### 2. Hands were sorted by hand ID instead of timestamp

The hand table and the impact chart sorted hands by their numeric ID. Hand IDs are
_usually_ increasing with time, but not strictly - and one sorting-order mismatch was
enough to hide the actual elimination hand behind an unrelated, later-sorted fold,
making it look (from the chart) like the player busted on a hand they'd actually
folded, several spots earlier.

Fix: sort by the hand's actual recorded date/time whenever it's available, falling
back to ID only when it isn't:

```js
export function handSortKey(h) {
  if (h.dateStr && h.timeStr) {
    return h.dateStr.replace(/\//g, '') + h.timeStr.replace(/:/g, '');
  }
  return String(h.id || '0').padStart(20, '0');
}
```

`tests/grouping.test.js` includes a fixture where a lower hand ID has a _later_
timestamp than a higher one, and asserts the chronological order wins.

Both bugs shipped in the original single-file version and went unnoticed until the
output was checked against what actually happened at the table - the regression tests
above are there so a future refactor can't silently reintroduce either one.

## Roadmap

Login and account creation are done. The full plan, build order and open questions are in
[`docs/ROADMAP.md`](docs/ROADMAP.md).
