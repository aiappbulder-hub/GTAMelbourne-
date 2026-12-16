// tools/melbourne/test-casino-rules.cjs: Crown Casino's rules (js/casino-rules.js), no browser.
//   node tools/melbourne/test-casino-rules.cjs
const path = require('path');
let bad = 0;
const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) bad = 1; };
// a small seeded rng (mulberry32)
const seeded = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
(async () => {
  const R = await import(path.join(__dirname, '../../js/casino-rules.js'));
  const { Blackjack, Shoe, handValue, parseCard, payoutFor } = R;
  const LIM = { min: 10, max: 5000 };
  // a table whose shoe deals exactly these cards: player, dealer, player, dealer, then the draws in order
  const rig = (cards) => { const t = new Blackjack(LIM, seeded(1)); t.shoe.force(cards); return t; };

  // --- the shoe ---
  const shoe = new Shoe(6, seeded(7), 0.25);
  ok(shoe.total === 312 && shoe.remaining === 312, '6 decks = 312 cards');
  const counts = {};
  for (let i = 0; i < 312; i++) { const c = shoe.draw(); counts[c.rank + c.suit] = (counts[c.rank + c.suit] || 0) + 1; }
  ok(Object.keys(counts).length === 52 && Object.values(counts).every((n) => n === 6), 'every card appears exactly 6 times');
  const s2 = new Shoe(6, seeded(8), 0.25);
  for (let i = 0; i < 312 - 78; i++) s2.draw();
  ok(s2.remaining === 78 && s2.needsShuffle, 'needs a shuffle at 25% (78 cards) left');
  const s3 = new Shoe(6, seeded(9), 0.25);
  for (let i = 0; i < 312 - 79; i++) s3.draw();
  ok(!s3.needsShuffle, '79 cards left: not yet');
  const t0 = new Blackjack(LIM, seeded(3));
  for (let i = 0; i < 312 - 70; i++) t0.shoe.draw();
  ok(t0.deal(10).shuffled && t0.shoe.remaining >= 312 - 4 - 0, 'deal() reshuffles a spent shoe first');
  ok(t0.shoe.remaining === 308, 'after the reshuffle the 4 dealt cards leave 308');
  let threw = false; try { t0.deal(10); } catch { threw = true; }
  ok(threw, 'cannot deal during a round');
  const bt = new Blackjack(LIM, seeded(4));
  ok(!bt.isValidBet(5) && bt.isValidBet(10) && bt.isValidBet(5000) && !bt.isValidBet(5010), 'bets are held to 10-5,000');

  // --- hand values ---
  const h = (...c) => handValue(c.map(parseCard));
  ok(h('AS', 'KH').total === 21 && h('AS', 'KH').soft, 'A+K = soft 21');
  ok(h('AS', 'AH', '9D').total === 21 && h('AS', 'AH', 'KD', '9C').total === 21 && !h('AS', 'AH', 'KD', '9C').soft, 'aces drop to 1 as needed');
  ok(h('KS', 'QH', '5D').total === 25, 'bust total');

  // --- natural 3:2 ---
  let t = rig(['AS', '9H', 'KD', '8C']);
  t.deal(100);
  let r = t.resolve();
  ok(t.state.phase === 'settled' && r.hands[0].outcome === 'blackjack' && r.hands[0].payout === 250 && r.net === 150, 'blackjack pays 3:2 ($100 returns $250)');
  ok(payoutFor('blackjack', 10) === 25 && payoutFor('blackjack', 25) === 62, '3:2 on small bets rounds down to whole dollars');
  t = rig(['AS', 'AH', 'KD', 'KC']);
  t.deal(100); r = t.resolve();
  ok(r.hands[0].outcome === 'push' && r.hands[0].payout === 100, 'both blackjack: push');
  t = rig(['9S', 'AH', '8D', 'KC']);
  t.deal(100); r = t.resolve();
  ok(r.hands[0].outcome === 'lose' && r.net === -100, 'dealer blackjack beats a 17');

  // --- plain play: dealer stands on 17 (soft too), draws to 17 ---
  t = rig(['KS', '6H', '9D', 'AC']); // dealer soft 17
  t.deal(100); t.stand();
  ok(t.state.dealer.length === 2 && t.resolve().dealerTotal === 17 && t.resolve().hands[0].outcome === 'win', 'dealer stands on soft 17; 19 beats 17');
  t = rig(['KS', '6H', '8D', '5C', '9S']); // dealer 11 draws 9 = 20
  t.deal(100); t.stand();
  ok(t.resolve().dealerTotal === 20 && t.resolve().hands[0].outcome === 'lose', 'dealer draws to 20 and beats 18');
  t = rig(['KS', '6H', '8D', 'KC', '9S']); // dealer 16 draws 9 = bust
  t.deal(100); t.stand();
  ok(t.resolve().dealerTotal === 25 && t.resolve().hands[0].outcome === 'win' && t.resolve().hands[0].payout === 200, 'dealer bust: even money');
  t = rig(['KS', 'KH', '9D', '9C']);
  t.deal(100); t.stand();
  ok(t.resolve().hands[0].outcome === 'push', 'equal totals push');
  t = rig(['KS', 'KH', '5D', '9C', 'QD']);
  t.deal(100); t.hit();
  ok(t.state.phase === 'settled' && t.resolve().hands[0].outcome === 'bust' && t.state.dealer.length === 2, 'bust: the dealer does not draw');

  // --- double ---
  t = rig(['5S', '6H', '6D', 'KC', '9S', '3H']);
  t.deal(100);
  ok(t.canDouble() && !t.canSplit(), 'double offered on two cards');
  t.double();
  r = t.resolve();
  ok(t.state.hands[0].bet === 200 && t.state.hands[0].cards.length === 3 && t.state.phase === 'settled', 'double: bet doubled, one card, stands');
  ok(r.hands[0].outcome === 'win' && r.hands[0].payout === 400 && r.net === 200, 'doubled 20 beats 16...');
  t = rig(['5S', '6H', '6D', 'KC', '9S']);
  t.deal(100); t.hit();
  ok(!t.canDouble(), 'no double after a hit');

  // --- split flow ---
  t = rig(['8S', 'KH', '8D', '7C', '3H', 'KS', '5C', 'QD']); // 8,8 vs K,7; split: hand1 8+3, hand2 8+K
  t.deal(100);
  ok(t.canSplit(), 'a pair offers a split');
  t.split();
  ok(t.state.hands.length === 2 && t.wagered === 200 && t.state.active === 0, 'split: two hands, one more bet, hand 1 to play');
  ok(t.state.hands[0].cards.map((c) => c.rank).join() === '8,3' && t.state.hands[1].cards.map((c) => c.rank).join() === '8,K', 'each hand got one card after the split');
  ok(!t.canSplit(), 'no re-split');
  t.hit(); // 11 + 5 = 16
  ok(t.state.active === 0 && t.state.hands[0].cards.length === 3, 'hit on hand 1 (11 -> 16)');
  t.stand();
  ok(t.state.active === 1 && t.state.phase === 'player', 'standing hand 1 moves to hand 2');
  t.stand(); // dealer 17 stands
  r = t.resolve();
  ok(t.state.phase === 'settled' && r.hands.length === 2 && r.dealerTotal === 17, 'both hands done: dealer plays');
  ok(r.hands[0].outcome === 'lose' && r.hands[1].outcome === 'win' && r.hands[0].payout === 0 && r.hands[1].payout === 200 && r.net === 0, 'split payouts: 16 loses, 18 wins, net 0');
  // 21 on a split hand is a plain win, not a natural
  t = rig(['KS', '9H', 'KD', '8C', 'AH', '5S']);
  t.deal(100); t.split();
  ok(t.state.hands[0].done && t.state.active === 1, 'a hand that makes 21 on the split stands on its own');
  t.stand(); r = t.resolve();
  ok(r.hands[0].outcome === 'win' && r.hands[0].payout === 200 && r.hands[1].outcome === 'lose' && r.net === 0, 'K+A after a split pays 1:1, not 3:2; the 15 loses');
  t = rig(['AS', '9H', 'AD', '8C', 'KH', 'QS']); // split aces: A+K, A+Q: one card each, then the dealer plays
  t.deal(100);
  ok(t.canSplit(), 'aces split');
  t.split();
  ok(t.state.phase === 'settled' && t.state.hands.every((x) => x.done && x.cards.length === 2), 'split aces get exactly one card each and stand');
  r = t.resolve();
  ok(r.hands.every((x) => x.outcome === 'win' && x.payout === 200) && !r.hands.some((x) => x.outcome === 'blackjack'), 'A+K after a split is 21 but pays 1:1, not 3:2 (dealer 17)');
  t = rig(['KS', '9H', 'QD', '8C', '2H', '3S']); // two tens split
  t.deal(100);
  ok(t.canSplit(), 'any two ten-value cards split');
  t = rig(['8S', 'KH', '8D', '7C', '3H', 'KS', '9D']); t.deal(100); t.split();
  ok(t.canDouble(), 'double is allowed on a split hand');
  t.double();
  ok(t.state.hands[0].bet === 200 && t.state.hands[0].doubled && t.state.active === 1 && t.wagered === 300, 'doubling hand 1 after a split: 200 + 100 wagered');
  ok(!t.state.hands[0].done === false && !t.canSplit(), 'hand 1 stands after its double');

  console.log(bad ? 'SOME FAILED' : 'ALL PASSED');
  process.exit(bad);
})().catch((e) => { console.error(e); process.exit(1); });
