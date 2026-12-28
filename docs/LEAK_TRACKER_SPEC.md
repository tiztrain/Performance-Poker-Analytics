# Leak Tracker: feature spec

A page that looks across **all** saved hands, not one tournament, and answers four questions:

1. What should I work on first?
2. What is it costing me?
3. How sure is the app?
4. Is it getting better?

Post-session only. Opponents appear as `Villain`. All logic goes in `src/engine/leaks/*` as pure, tested functions, with DOM code in
`src/render/*`.

## 1. How it works

```
upload files -> parse -> save hands (no duplicates) -> run detectors -> cost each spot -> rank -> Leaks page
```

Results are recalculated from the saved hands whenever files are added or a filter changes. Never store the rankings themselves.

## 2. Saved hands

Already built (`src/render/historyStore.js`, plus cloud history for signed-in users). Kept here for reference.

- Use IndexedDB. `localStorage` is too small (5,730 hands is about 8.6 MB of text).
- Key each hand by hand ID so uploading the same file twice adds nothing.
- Store the raw hand text. It is parsed again on every load, so parser fixes reach old hands without a `parserVersion`
  (owner's decision, 28 Dec 2026).
- Provide "delete all". Export is in the backlog (owner's decision, 28 Dec 2026). A login and cloud storage can replace this later behind the same interface: `addHands`, `getHands(filter)`,
  `clear`.

## 3. Detectors

A detector finds one type of spot. Adding a leak should mean adding one file and nothing else.

```js
{
  id: 'weakCallOutsideBb',
  title: 'Calling raises with weak hands',
  costType: 'measured',            // or 'frequency'
  find(hand) { return { handId, actionIndex } || null; },   // max one per hand: the first match
  advice: 'Fold K9, Q9 and low offsuit hands to a raise unless you are in the big blind.',
}
```

### 3.1 Measured detectors (cost in bb)

"Hero's hand class" uses the board at the time of the decision. **Top pair**: a hole card pairs the highest board card. **Underpair**: a pocket
pair that has not made a set and is below the highest board card.

| id                  | Rule                                                                                                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `weakCallOutsideBb` | Hero's first preflop action is a call of exactly one raise, not in the BB. No pair, no ace, lowest card 9 or below, and either the high card is K/Q or the hand is offsuit |
| `bbCallLowOffsuit`  | Same, but in the BB: offsuit, no pair, highest card J or below, lowest card 9 or below                                                                                     |
| `smallPairContinue` | 22-66, underpair, hero calls or raises when facing a postflop bet                                                                                                          |
| `topPairCallRaise`  | Top pair, hero already bet or raised this street, was raised, and calls                                                                                                    |
| `topPairCallBigBet` | Top pair, hero has not bet or raised this street, and calls a bet that is all-in, at least 60% of the pot, or costs 10bb or more                                           |
| `onePairReraise`    | One pair, hero already bet or raised this street, was raised, and raises again                                                                                             |

### 3.2 Frequency detectors (no direct cost)

These are mistakes of **not** doing something, so past results cannot show the cost.

| id               | Rule                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `cbetMissedFlop` | C-bet % when hero has no pair on the flop. Split into heads-up in position, heads-up out of position, and multiway |
| `cbetOverall`    | C-bet % against the user's target range                                                                            |

Show the gap to target and label it **"cost not measurable"**. Do not invent a bb figure, and do not rank these against measured costs. Give them
their own section.

## 4. Cost: the part that is easy to get wrong

### 4.1 Measure from the decision, not the whole hand

```
costOfDecision = (bb collected at the end) - (bb hero put in from this decision onward, net of returned bets)
```

This compares the choice with folding, which is always worth 0 from that point. The UI labels it **"Measured cost vs
folding"**, to keep it apart from the Play quality tab's **"Estimated mistake cost"** (owner's decision, 28 Dec 2026). **Do not use the hand's net result.** Money that went in before the
decision was already spent.

This changes conclusions. On the reference data, `topPairCallRaise` shows **-211bb** by whole-hand result but **+64bb** measured from the
decision. The first number wrongly calls it a leak.

### 4.2 Remove all-in luck

If hero is all-in heads-up before the river and both hands are shown, replace the bb collected with `equity x final pot`. Enumerate every runout on the
flop and turn, and use simulation with a fixed seed preflop. Show both figures: "Actual" and "Luck-adjusted". Rank on luck-adjusted.

### 4.3 Report as a rate

`costPer100 = -100 x total / hands in the period`. This lets different periods be compared.

### 4.4 Limits to state in the UI

- "Compared with folding" does not prove calling was best; raising might have been better.
- Costs overlap when one hand triggers two detectors, so never add them into one total.
- Results are in bb, not money, and there is no ICM.

## 5. Confidence and ranking

For each measured detector, take the luck-adjusted result of every spot, then compute `mean`, and `se = standard deviation / sqrt(n)`.

| Label      | Rule                   | Shown as                             |
| ---------- | ---------------------- | ------------------------------------ |
| Collecting | n < 20                 | "Not enough hands yet", never ranked |
| Not a leak | mean >= 0              | Listed under "Not a problem"         |
| Unproven   | loss is less than 1 se | Low, greyed                          |
| Possible   | 1 to 2 se              | Medium                               |
| Likely     | more than 2 se         | High                                 |

```
priority = recentCostPer100 x weight      // Unproven 0.25, Possible 0.6, Likely 1.0
```

- **Recent** = the last 2,500 hands, adjustable. Confidence uses all hands; cost uses recent hands. That way a fixed leak drops down.
- Show at most **three** priorities.
- Several detectors tested at once will throw up false alarms, so "Likely" is not proof.

### Trend

Compare the recent window with the hands before it:

- **Fixed**: was Possible or Likely before, recent mean >= 0, recent n >= 10. Move to a "Fixed" list and reopen it if it returns.
- **Improving / Getting worse**: cost per 100 changed by more than 25%, with 10 or more spots in each window. Otherwise **No clear change**.

Keep thresholds in one config file.

## 6. Filters

Format (regular, turbo, hyper, satellite), date range, and stack depth. Default to one format. An "All formats" view is allowed but must be labelled as
blended.

## 7. The page

**Top: up to three cards**

> **1. Calling low offsuit hands in the big blind**
> Costing about 1.9bb per 100 hands. Medium confidence, 85 spots.
> No clear change / Improving / Getting worse
> _Fix:_ fold low offsuit hands to a raise unless the price is excellent.
> [See the hands]

**Below:** frequency leaks, Fixed, Not a problem, Collecting.

**"See the hands"** lists the spots, largest luck-adjusted loss first, each opening the existing hand view. Include the wins too. Showing only losses
makes everything look like a leak.

**Focus:** the user can pin one or two leaks. After each upload, show how those went: "7 chances, followed the plan 5 times."

## 8. Fix the existing stats first

Done in PR 50 and PR 51. All-in opens stay out of 3-bet chances, since the opener can't respond to a re-raise (owner's
decision, 28 Dec 2026).

The Leaks page depends on these. The app was compared with an independent count over about the same 15 days:

| Stat          | App                | Independent count  | Likely problem                      |
| ------------- | ------------------ | ------------------ | ----------------------------------- |
| C-bet         | 119 of 418 (28.5%) | 116 of 328 (35.4%) | Too many chances counted            |
| 3-bet         | 6.4%               | 10.2%              | Check which hands count as a chance |
| Fold to c-bet | 45.1%              | 43.9%              | Looks right                         |

- **C-bet chance:** hero made the last preflop raise, hero acts on the flop, and nobody has bet before hero.
- **3-bet chance:** exactly one raise before hero, hero has not raised, and the amount to call is less than hero's stack.

## 9. Reference results for tests

From 5,730 hands, 15 Nov to 28 Dec 2026, all formats, five export files. Small differences are fine if they can be explained.

**Stats:** VPIP 33.3% (1887/5665), PFR 21.2% (1203/5665), 3-bet 9.8% (195/1988; all-in opens left out), c-bet 38.9% (213/547), fold to c-bet 45.8% (142/310).

**C-bet with no pair:** all 51/259, heads-up in position 36/95, heads-up out of position 5/74, multiway 10/90. **Pair or better:** 162/288.

| Detector            | Spots | Actual bb | Luck-adjusted bb | Mean ± se     | To 18 Dec (3,115 hands) | From 21 Dec (2,615 hands) |
| ------------------- | ----- | --------- | ---------------- | ------------- | ----------------------- | ------------------------- |
| `weakCallOutsideBb` | 58    | -161      | -161             | -2.77 ± 1.11  | -137 (50)               | -24 (8)                   |
| `bbCallLowOffsuit`  | 85    | -169      | -157             | -1.84 ± 1.16  | -108 (57)               | -49 (28)                  |
| `smallPairContinue` | 33    | -304      | -231             | -7.00 ± 3.25  | -237 (21)               | +6 (12)                   |
| `topPairCallRaise`  | 21    | +64       | +211             | +10.05 ± 5.94 | +99 (11)                | +112 (10)                 |
| `topPairCallBigBet` | 22    | +491      | +477             | +21.70 ± 6.28 | +146 (8)                | +332 (14)                 |
| `onePairReraise`    | 17    | -32       | +23              | +1.34 ± 7.42  | +19 (9)                 | +4 (8)                    |

The last two columns are luck-adjusted bb, with spots in brackets.

**Expected outcome:** `smallPairContinue` is Fixed. `bbCallLowOffsuit` (Possible) and `weakCallOutsideBb` (Likely) are the measured priorities. Both top-pair
detectors are "Not a problem". `onePairReraise` is Collecting.

**Parser checks:** in every hand, money in equals money collected. Uploading the same file twice changes nothing.

Keep personal hand files out of the public repo. Use small made-up hands for committed tests and run the full comparison locally.

## 10. Build order (one branch and pull request each)

1. Fix the c-bet and 3-bet counts, with tests.
2. Saved hands in IndexedDB, with duplicate removal. Already built.
3. Cost function (4.1), with a test where whole-hand result and decision cost have opposite signs.
4. Detector interface, `weakCallOutsideBb` and `smallPairContinue`, and a plain list page. **Usable from here.**
5. Luck adjustment, confidence, and ranking.
6. Remaining detectors, trend, and the Fixed list.
7. Focus tracking and page polish.

## 11. Not in version one

- AI-written advice. The rules find and cost the leaks; an AI could later explain a ranked leak in plain words, but must not produce the numbers.
- Automatic discovery of new leaks. Searching many combinations finds patterns that are only luck.
- Any use during play.
