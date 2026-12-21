// Modelled on a reviewed hand (made-up player IDs, like src/sample-hand.js). Hero checks J9 suited in
// the big blind four-way, checks second pair on K-9-7, min-raises a small turn stab with a player
// still to act, then bets 75% of the pot on the river with second pair.
export const THIN_RIVER_BET = `CoinPoker Hand #900000000140: NLH (100/200/25) 2026/09/20 21:00:00 AEST
Tournament 'Test Regular' '50110' 6-max Seat #6 is the button
Seat 1: g1g00001 (10,000 in chips)
Seat 2: Hero (10,000 in chips)
Seat 3: g1g00003 (10,000 in chips)
Seat 4: g1g00004 (10,000 in chips)
Seat 5: g1g00005 (10,000 in chips)
Seat 6: g1g00006 (10,000 in chips)
g1g00001: posts ante 25
Hero: posts ante 25
g1g00003: posts ante 25
g1g00004: posts ante 25
g1g00005: posts ante 25
g1g00006: posts ante 25
g1g00001: posts small blind 100
Hero: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Js 9h]
g1g00003: folds
g1g00004: calls 200
g1g00005: folds
g1g00006: calls 200
g1g00001: calls 100
Hero: checks
*** FLOP *** [Kc 9s 7d]
g1g00001: checks
Hero: checks
g1g00004: checks
g1g00006: checks
*** TURN *** [Kc 9s 7d] [2s]
g1g00001: checks
Hero: checks
g1g00004: checks
g1g00006: bets 300
g1g00001: folds
Hero: raises 300 to 600
g1g00004: folds
g1g00006: calls 300
*** RIVER *** [Kc 9s 7d 2s] [5c]
Hero: bets 1,600
g1g00006: calls 1,600
*** SHOWDOWN ***
Hero: shows [Js 9h] (One Pair)
g1g00006: shows [8h 6h] (Straight)
g1g00006 collected 5,350 from pot
*** SUMMARY ***
Total pot 5,350
Board [ Kc 9s 7d 2s 5c ]`;
