// Crown Casino rules: pure logic, no three.js and no DOM (so tools/melbourne/test-casino-rules.cjs runs it in node).
// The blackjack shoe and table, the roulette bets and the Lucky Wheel are ported from Leonida's src/casino/*.ts
// (https://github.com/bridge-mind/leonida, MIT, (c) 2026 BridgeMind; see CREDITS.md). Randomness is always injected as
// rng: () => number in [0, 1), so tests can script exact hands and spins. js/casino.js draws the panels and moves the money.

// ---- cards and the shoe -----------------------------------------------------------------------------------------------
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };

/** 'AS', '10H', 'TH', 'kd' to { rank, suit }; throws on a bad code */
export function parseCard(code) {
  const text = String(code).trim().toUpperCase();
  const suit = text.slice(-1);
  let rank = text.slice(0, -1);
  if (rank === 'T') rank = '10';
  if (!SUITS.includes(suit) || !RANKS.includes(rank)) throw new Error(`bad card code '${code}'`);
  return { rank, suit };
}
export const cardCode = (c) => `${c.rank}${c.suit}`;
export const isRed = (c) => c.suit === 'H' || c.suit === 'D';

/** Blackjack value of a rank: aces count 11 here and are demoted by handValue */
export function rankValue(rank) {
  if (rank === 'A') return 11;
  if (rank === 'K' || rank === 'Q' || rank === 'J') return 10;
  return Number(rank);
}
/** Best total up to 21 when possible (otherwise the lowest, busted), and whether an ace still counts 11 */
export function handValue(cards) {
  let total = 0, aces = 0;
  for (const c of cards) { const v = rankValue(c.rank); total += v; if (v === 11) aces++; }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

/** A multi-deck shoe. force() queues cards that are dealt before the shuffled stock (how tests script a hand). */
export class Shoe {
  constructor(decks, rng, reshuffleFraction = 0.25) {
    this.decks = decks; this.rng = rng; this.reshuffleFraction = reshuffleFraction;
    this.stock = []; this.forced = [];
    this.shuffledMidHand = false; // (the stock ran dry in the middle of a hand)
    this.shuffle();
  }
  get total() { return this.decks * 52; }
  get remaining() { return this.stock.length + this.forced.length; }
  /** Reshuffle before the next deal once this fraction (or less) of the shoe remains */
  get needsShuffle() { return this.stock.length <= this.total * this.reshuffleFraction; }
  shuffle() {
    const s = this.stock;
    s.length = 0;
    for (let d = 0; d < this.decks; d++) for (const suit of SUITS) for (const rank of RANKS) s.push({ rank, suit });
    for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); const t = s[i]; s[i] = s[j]; s[j] = t; }
  }
  force(cards) { this.forced.length = 0; for (const c of cards) this.forced.push(typeof c === 'string' ? parseCard(c) : c); }
  clearForced() { this.forced.length = 0; }
  draw() {
    const f = this.forced.shift();
    if (f) return f;
    if (this.stock.length === 0) { this.shuffle(); this.shuffledMidHand = true; }
    return this.stock.pop();
  }
}

// ---- blackjack --------------------------------------------------------------------------------------------------------
// House rules: a 6-deck shoe reshuffled at 25% penetration, the dealer stands on every 17, a natural pays 3 to 2, a push
// returns the bet, no insurance, double on the first two cards only (one card, then stand), one split of a pair (no
// re-split), split aces get exactly one card each, and 21 after a split is a plain win (not a natural).
// Chips: the caller takes each bet when it is placed (deal, double, split) and pays resolve().hands[i].payout afterwards.
export const BLACKJACK_DECKS = 6;
export const BLACKJACK_RESHUFFLE_FRACTION = 0.25;
export const BLACKJACK_PAYS = 1.5;
const DEALER_STANDS_AT = 17;

/** What a hand returns to the player for its bet (the stake included; 0 when lost) */
export function payoutFor(outcome, bet) {
  switch (outcome) {
    case 'blackjack': return bet + Math.floor(bet * BLACKJACK_PAYS);
    case 'win': return bet * 2;
    case 'push': return bet;
    default: return 0; // lose, bust
  }
}

export class Blackjack {
  /** limits: { min, max }; shoe optional (a test's rigged one) */
  constructor(limits, rng, shoe = null) {
    this.limits = limits;
    this.shoe = shoe || new Shoe(BLACKJACK_DECKS, rng, BLACKJACK_RESHUFFLE_FRACTION);
    this.state = { phase: 'betting', hands: [], active: 0, dealer: [], holeHidden: true };
    this._res = null;
  }
  isValidBet(bet) { return Number.isInteger(bet) && bet >= this.limits.min && bet <= this.limits.max; }
  get activeHand() { return this.state.hands[this.state.active]; }
  get wagered() { return this.state.hands.reduce((s, h) => s + h.bet, 0); }

  /** Starts a round; returns { shuffled } (the shoe was reshuffled first) */
  deal(bet) {
    const s = this.state;
    if (s.phase !== 'betting') throw new Error('blackjack: round in progress');
    if (!this.isValidBet(bet)) throw new Error(`blackjack: bet ${bet} outside limits ${this.limits.min}-${this.limits.max}`);
    let shuffled = false;
    if (this.shoe.needsShuffle) { this.shoe.shuffle(); shuffled = true; }
    this.shoe.shuffledMidHand = false;
    this._res = null;
    s.hands.length = 0; s.dealer.length = 0; s.active = 0; s.holeHidden = true;
    const hand = { cards: [], bet, doubled: false, fromSplit: false, done: false, natural: false };
    s.hands.push(hand);
    hand.cards.push(this.shoe.draw());
    s.dealer.push(this.shoe.draw());
    hand.cards.push(this.shoe.draw());
    s.dealer.push(this.shoe.draw());
    const pN = handValue(hand.cards).total === 21, dN = handValue(s.dealer).total === 21;
    if (pN || dN) { hand.natural = pN; hand.done = true; s.holeHidden = false; s.phase = 'settled'; } else s.phase = 'player';
    return { shuffled };
  }

  canHit() { return this.state.phase === 'player' && !this.activeHand.done; }
  canStand() { return this.canHit(); }
  canDouble() { if (!this.canHit()) return false; const h = this.activeHand; return h.cards.length === 2 && !h.doubled; }
  canSplit() {
    if (!this.canHit()) return false;
    const h = this.activeHand;
    if (h.fromSplit || h.cards.length !== 2 || this.state.hands.length > 1) return false;
    return rankValue(h.cards[0].rank) === rankValue(h.cards[1].rank); // (any two tens split, as in Leonida)
  }

  hit() {
    if (!this.canHit()) throw new Error('blackjack: cannot hit');
    const h = this.activeHand, card = this.shoe.draw();
    h.cards.push(card);
    if (handValue(h.cards).total >= 21) h.done = true;
    this._advance();
    return card;
  }
  stand() { if (!this.canStand()) throw new Error('blackjack: cannot stand'); this.activeHand.done = true; this._advance(); }
  /** Doubles the bet (the caller takes hand.bet / 2 more), one card, then stands */
  double() {
    if (!this.canDouble()) throw new Error('blackjack: cannot double');
    const h = this.activeHand;
    h.bet *= 2; h.doubled = true;
    const card = this.shoe.draw();
    h.cards.push(card);
    h.done = true;
    this._advance();
    return card;
  }
  /** Splits the pair into two hands (the caller takes one more bet); split aces get one card each and stand */
  split() {
    if (!this.canSplit()) throw new Error('blackjack: cannot split');
    const s = this.state, first = this.activeHand, moved = first.cards.pop();
    const second = { cards: [moved], bet: first.bet, doubled: false, fromSplit: true, done: false, natural: false };
    first.fromSplit = true;
    s.hands.push(second);
    first.cards.push(this.shoe.draw());
    second.cards.push(this.shoe.draw());
    if (moved.rank === 'A') { first.done = true; second.done = true; } else {
      if (handValue(first.cards).total === 21) first.done = true;
      if (handValue(second.cards).total === 21) second.done = true;
    }
    this._advance();
  }
  _advance() {
    const s = this.state;
    while (s.active < s.hands.length && s.hands[s.active].done) s.active++;
    if (s.active < s.hands.length) return;
    s.active = s.hands.length - 1;
    this._playDealer();
  }
  _playDealer() {
    const s = this.state;
    s.holeHidden = false;
    // with every hand busted the dealer only turns the hole card over
    if (s.hands.some((h) => handValue(h.cards).total <= 21)) while (handValue(s.dealer).total < DEALER_STANDS_AT) s.dealer.push(this.shoe.draw());
    s.phase = 'settled';
  }

  /** Per-hand outcomes and the net chip delta; only once phase is 'settled' */
  resolve() {
    const s = this.state;
    if (s.phase !== 'settled') throw new Error('blackjack: round not finished');
    if (this._res) return this._res;
    const dealerTotal = handValue(s.dealer).total, dealerNatural = s.dealer.length === 2 && dealerTotal === 21;
    const hands = [];
    let net = 0;
    for (const h of s.hands) {
      const total = handValue(h.cards).total;
      let outcome;
      if (total > 21) outcome = 'bust';
      else if (h.natural) outcome = dealerNatural ? 'push' : 'blackjack';
      else if (dealerNatural) outcome = 'lose';
      else if (dealerTotal > 21 || total > dealerTotal) outcome = 'win';
      else if (total === dealerTotal) outcome = 'push';
      else outcome = 'lose';
      const payout = payoutFor(outcome, h.bet);
      net += payout - h.bet;
      hands.push({ outcome, bet: h.bet, payout, total });
    }
    this._res = { hands, dealerTotal, net };
    return this._res;
  }
  /** Clears the table for the next bet */
  reset() { const s = this.state; s.phase = 'betting'; s.hands.length = 0; s.dealer.length = 0; s.active = 0; s.holeHidden = true; this._res = null; }
}

// ---- roulette ---------------------------------------------------------------------------------------------------------
// A single-zero European wheel (Crown's tables are single zero; Leonida's is American with a 00, which is not used here).
// Pockets are the integers 0..36. A bet is { kind, amount } plus pockets (inside bets) or index 0..2 (dozen, column).
export const POCKET_COUNT = 37;
export const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const pocketColor = (n) => (n === 0 ? 'green' : RED_NUMBERS.has(n) ? 'red' : 'black');
export const isValidPocket = (n) => Number.isInteger(n) && n >= 0 && n < POCKET_COUNT;

/** Winnings per chip staked (the stake comes back on top) */
export const ROULETTE_ODDS = { straight: 35, split: 17, street: 11, corner: 8, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1, dozen: 2, column: 2 };
const INSIDE_SIZE = { straight: 1, split: 2, street: 3, corner: 4 };
const gridPos = (n) => ({ col: Math.floor((n - 1) / 3), row: (n - 1) % 3 }); // the table's layout: 3 rows, 12 columns, 1 at the bottom left

function validSplit(a, b) {
  if (a === 0 || b === 0) { const n = a === 0 ? b : a; return n === 1 || n === 2 || n === 3; } // zero touches 1, 2 and 3 on a single-zero layout
  const pa = gridPos(a), pb = gridPos(b);
  return (pa.col === pb.col && Math.abs(pa.row - pb.row) === 1) || (pa.row === pb.row && Math.abs(pa.col - pb.col) === 1);
}
export function isValidRouletteBet(bet) {
  if (!Number.isInteger(bet.amount) || bet.amount <= 0 || !(bet.kind in ROULETTE_ODDS)) return false;
  if (bet.kind in INSIDE_SIZE) {
    const p = bet.pockets;
    if (!Array.isArray(p) || p.length !== INSIDE_SIZE[bet.kind] || !p.every(isValidPocket) || new Set(p).size !== p.length) return false;
    if (bet.kind === 'straight') return true;
    if (bet.kind === 'split') return validSplit(p[0], p[1]);
    const q = [...p].sort((x, y) => x - y);
    if (q[0] === 0) return false;
    if (bet.kind === 'street') return q[0] % 3 === 1 && q[1] === q[0] + 1 && q[2] === q[0] + 2;
    const g = gridPos(q[0]);
    return g.row < 2 && g.col < 11 && q[1] === q[0] + 1 && q[2] === q[0] + 3 && q[3] === q[0] + 4;
  }
  if (bet.kind === 'dozen' || bet.kind === 'column') return bet.index === 0 || bet.index === 1 || bet.index === 2;
  return true;
}
export function betCovers(bet, n) {
  switch (bet.kind) {
    case 'straight': case 'split': case 'street': case 'corner': return bet.pockets.includes(n);
    case 'red': return pocketColor(n) === 'red';
    case 'black': return pocketColor(n) === 'black';
    case 'odd': return n !== 0 && n % 2 === 1;
    case 'even': return n !== 0 && n % 2 === 0;
    case 'low': return n >= 1 && n <= 18;
    case 'high': return n >= 19 && n <= 36;
    case 'dozen': return n !== 0 && Math.floor((n - 1) / 12) === bet.index;
    case 'column': return n !== 0 && (n - 1) % 3 === bet.index; // column 0 is 1,4,7...34 (the bottom row of the layout)
    default: return false;
  }
}
/** What a bet returns for the pocket that came up: stake + winnings, or 0 */
export function roulettePayout(bet, n) { return betCovers(bet, n) ? bet.amount * (ROULETTE_ODDS[bet.kind] + 1) : 0; }
/** perBet (what each returns), returned, wagered and net for a set of bets */
export function settleRoulette(bets, n) {
  if (!isValidPocket(n)) throw new Error(`roulette: bad pocket ${n}`);
  const perBet = bets.map((b) => roulettePayout(b, n));
  const returned = perBet.reduce((a, b) => a + b, 0), wagered = bets.reduce((a, b) => a + b.amount, 0);
  return { perBet, returned, wagered, net: returned - wagered };
}
export const spinPocket = (rng) => Math.min(POCKET_COUNT - 1, Math.floor(rng() * POCKET_COUNT));
export function describeBet(bet) {
  switch (bet.kind) {
    case 'straight': return `Straight ${bet.pockets[0]}`;
    case 'split': case 'street': case 'corner': return `${bet.kind[0].toUpperCase()}${bet.kind.slice(1)} ${bet.pockets.join('-')}`;
    case 'dozen': return `${['1st', '2nd', '3rd'][bet.index]} 12 (${bet.index * 12 + 1}-${bet.index * 12 + 12})`;
    case 'column': return `Column ${bet.index + 1}`;
    case 'low': return '1-18';
    case 'high': return '19-36';
    default: return bet.kind[0].toUpperCase() + bet.kind.slice(1);
  }
}
/** The panel's quick bets: key -> bet (without the amount) */
export const QUICK_BETS = [
  ['1', 'Red', { kind: 'red' }], ['2', 'Black', { kind: 'black' }], ['3', 'Odd', { kind: 'odd' }], ['4', 'Even', { kind: 'even' }],
  ['5', 'Zero 35:1', { kind: 'straight', pockets: [0] }],
  ['6', '1st 12', { kind: 'dozen', index: 0 }], ['7', '2nd 12', { kind: 'dozen', index: 1 }], ['8', '3rd 12', { kind: 'dozen', index: 2 }],
  ['9', '1-18', { kind: 'low' }], ['0', '19-36', { kind: 'high' }],
  ['Q', 'Col 1', { kind: 'column', index: 0 }], ['W', 'Col 2', { kind: 'column', index: 1 }], ['E', 'Col 3', { kind: 'column', index: 2 }]
];

// ---- the Lucky Wheel --------------------------------------------------------------------------------------------------
// 20 weighted segments, one spin per day. The prize is picked first and the pointer is then turned to land on that segment.
// (Leonida's has chips and mystery prizes too; Crown pays cash and one rare car.)
const cash = (amount, weight, color) => ({ prize: { kind: 'cash', amount }, weight, label: '$' + amount.toLocaleString('en-US'), color });
const car = { prize: { kind: 'car' }, weight: 1, label: 'RARE CAR', color: '#ff4fa3' };
export const WHEEL_SEGMENTS = [
  cash(500, 10, '#4ee06a'), cash(1500, 8, '#35e6ff'), cash(1000, 8, '#3fbf5a'), cash(250, 6, '#d8d8d8'), cash(500, 10, '#4ee06a'),
  cash(2500, 5, '#ffd23f'), cash(3000, 4, '#a35bff'), cash(750, 9, '#4ee06a'), cash(250, 6, '#d8d8d8'), cash(500, 10, '#4ee06a'),
  car, cash(1000, 8, '#3fbf5a'), cash(1500, 8, '#35e6ff'), cash(5000, 2, '#ffb347'), cash(500, 10, '#4ee06a'),
  cash(250, 6, '#d8d8d8'), cash(1000, 8, '#3fbf5a'), cash(3000, 4, '#a35bff'), cash(10000, 1, '#ff8a1f'), cash(750, 9, '#4ee06a')
];
export const WHEEL_SEGMENT_COUNT = WHEEL_SEGMENTS.length;
export const WHEEL_TOTAL_WEIGHT = WHEEL_SEGMENTS.reduce((s, g) => s + g.weight, 0);

export class LuckyWheel {
  constructor(rng, lastSpinDay = 0) { this.rng = rng; this.lastSpinDay = lastSpinDay; }
  canSpin(day) { return day !== this.lastSpinDay; }
  /** A weighted segment index */
  pickIndex() {
    let roll = this.rng() * WHEEL_TOTAL_WEIGHT;
    for (let i = 0; i < WHEEL_SEGMENTS.length; i++) { roll -= WHEEL_SEGMENTS[i].weight; if (roll < 0) return i; }
    return WHEEL_SEGMENTS.length - 1;
  }
  /** Uses the day's spin; null when already spun today. forcedIndex is for tests and rigs. */
  spin(day, forcedIndex) {
    if (!this.canSpin(day)) return null;
    const index = Number.isInteger(forcedIndex) && forcedIndex >= 0 && forcedIndex < WHEEL_SEGMENT_COUNT ? forcedIndex : this.pickIndex();
    this.lastSpinDay = day;
    return { index, segment: WHEEL_SEGMENTS[index] };
  }
}
/** Angle (radians) of a segment's centre, clockwise from the pointer at the top */
export const segmentAngle = (i) => ((i + 0.5) / WHEEL_SEGMENT_COUNT) * Math.PI * 2;
/** How far (radians, clockwise) the disc must have turned for the pointer to be over segment i, with `turns` full turns and an offset within the segment (-0.5..0.5 of its width) */
export const wheelRestAngle = (i, turns = 5, offset = 0) => turns * Math.PI * 2 + (Math.PI * 2 - segmentAngle(i)) % (Math.PI * 2) - offset * (Math.PI * 2 / WHEEL_SEGMENT_COUNT);
/** The segment under the pointer when the disc has turned `angle` clockwise */
export function segmentAtAngle(angle) {
  const a = ((-angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return Math.floor(a / (Math.PI * 2 / WHEEL_SEGMENT_COUNT)) % WHEEL_SEGMENT_COUNT;
}
