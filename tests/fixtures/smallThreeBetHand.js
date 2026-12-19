// Modelled on a reviewed hand (made-up player IDs, like src/sample-hand.js). Hero has 25bb in the
// big blind with JJ, 3-bets a 2.5bb button open to only 4bb, calls a flop bet on K-6-8 that leaves
// less than a pot behind, then folds the turn to an all-in needing about 28%.
export const SMALL_THREE_BET = `CoinPoker Hand #900000000130: NLH (100/200/25) 2026/09/19 21:00:00 AEST
Tournament 'Test Regular' '50100' 6-max Seat #6 is the button
Seat 1: f1f00001 (10,000 in chips)
Seat 2: Hero (5,000 in chips)
Seat 3: f1f00003 (10,000 in chips)
Seat 4: f1f00004 (10,000 in chips)
Seat 5: f1f00005 (10,000 in chips)
Seat 6: f1f00006 (12,000 in chips)
f1f00001: posts ante 25
Hero: posts ante 25
f1f00003: posts ante 25
f1f00004: posts ante 25
f1f00005: posts ante 25
f1f00006: posts ante 25
f1f00001: posts small blind 100
Hero: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Jc Jh]
f1f00003: folds
f1f00004: folds
f1f00005: folds
f1f00006: raises 300 to 500
f1f00001: folds
Hero: raises 300 to 800
f1f00006: calls 300
*** FLOP *** [Kd 6d 8s]
Hero: checks
f1f00006: bets 1,350
Hero: calls 1,350
*** TURN *** [Kd 6d 8s] [3c]
Hero: checks
f1f00006: ALLIN 2,825
Hero: folds
f1f00006: RETURN 2,825
f1f00006 collected 4,550 from pot
*** SUMMARY ***
Total pot 4,550
Board [ Kd 6d 8s 3c ]`;
