// A three-way hand modelled on a reviewed one (made-up player IDs, like src/sample-hand.js).
// Hero has K6 (no spade) in the small blind and calls an early open and a call. Hero flops top pair
// with a 6 kicker on a three-spade board, calls the flop and the turn, then folds the river when a
// fourth spade arrives, needing only about 19%.
export const DOMINATED = `CoinPoker Hand #900000000080: NLH (100/200/0) 2026/09/13 21:00:00 AEST
Tournament 'Test Regular' '50040' 6-max Seat #6 is the button
Seat 1: Hero (20,000 in chips)
Seat 2: f0f00001 (20,000 in chips)
Seat 3: f0f00002 (20,000 in chips)
Seat 4: f0f00003 (20,000 in chips)
Seat 5: f0f00004 (20,000 in chips)
Seat 6: f0f00005 (20,000 in chips)
Hero: posts small blind 100
f0f00001: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Kh 6h]
f0f00002: raises 300 to 500
f0f00003: folds
f0f00004: folds
f0f00005: calls 500
Hero: calls 400
f0f00001: folds
*** FLOP *** [Ks 9s 7s]
Hero: checks
f0f00002: bets 850
f0f00005: calls 850
Hero: calls 850
*** TURN *** [Ks 9s 7s] [2c]
Hero: checks
f0f00002: checks
f0f00005: bets 2,125
Hero: calls 2,125
f0f00002: folds
*** RIVER *** [Ks 9s 7s 2c] [Js]
Hero: checks
f0f00005: bets 2,660
Hero: folds
f0f00005: RETURN 2,660
f0f00005 collected 8,500 from pot
*** SUMMARY ***
Total pot 8,500
Board [ Ks 9s 7s 2c Js ]`;
