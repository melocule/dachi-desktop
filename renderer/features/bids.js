// The AI dachis don't make friends with the others: it's you they're attached to. When one hops, that's its bid for your
// attention. Click it, open its app or just answer it, and you grow closer, the more so if you're quick. Leave it hopping
// and it gets lonely, a cloud comes up over it, and you drift apart until you come back. Only on your screen.
//
// Only time at your computer counts. Nobody's hurt by a night's sleep, a meeting or a day off.
const BID_MINUTE = 60_000;
const BOND_MOST = 5; // hearts
const BOND_START = 2;
const BID_QUICK = 2 * BID_MINUTE; // answered within this is worth more
const BID_PATIENT = 5 * BID_MINUTE; // how long it hops before it minds
const BID_LONELY = 30 * BID_MINUTE; // after that, from fine to as lonely as it gets
const BID_COOLS = 0.5; // hearts an hour, left hopping
const UNSEEN_LONELY = 8 * 60 * BID_MINUTE; // the same without a bid, if you just never look in
const LONELY_COOLS = 0.05; // hearts an hour, once it's really lonely
const COOLS_MOST = 0.5; // hearts a day, so no one bad day undoes weeks
const ANSWER_WARMS = 0.08; // hearts, twice that if you're quick; the next in a day are worth ever less
const VISIT_WARMS = 0.04; // looking in when it didn't ask
const VISIT_GAP = 10 * BID_MINUTE; // going back and forth between windows is one visit
const BID_DOWN = 0.35; // this lonely, there's a cloud
const BID_VERY_DOWN = 0.7; // and this lonely, it hangs its head
const TICK_MOST = 2_000; // ms: more than this between ticks, and the computer was asleep

const newBond = () => ({ hearts: BOND_START, lonely: 0, seen: 0, day: '', answers: 0, cooled: 0 });
function bondToday(bond, now) {
  const day = new Date(now).toDateString();
  return bond.day === day ? { ...bond } : { ...bond, day, answers: 0, cooled: 0 };
}

// waited: ms at your computer since it asked, or null if it didn't: you just looked in.
function bidAnswered(bond, waited, now) {
  const next = bondToday(bond, now);
  const asked = waited !== null;
  if (!asked && now - bond.seen < VISIT_GAP) return { ...next, seen: now };
  const worth = asked ? ANSWER_WARMS * (waited <= BID_QUICK ? 2 : 1) : VISIT_WARMS;
  next.hearts = Math.min(BOND_MOST, bond.hearts + worth / (1 + next.answers / 3));
  next.lonely = Math.max(0, bond.lonely - (asked ? 0.6 : 0.4));
  next.answers++;
  next.seen = now;
  return next;
}

// `ms` go by at your computer without you looking at it. waited: as above.
function bidIgnored(bond, waited, ms, now) {
  const next = bondToday(bond, now);
  const hopping = waited !== null && waited > BID_PATIENT;
  next.lonely = Math.min(1, bond.lonely + ms / (hopping ? BID_LONELY : UNSEEN_LONELY));
  const hourly = hopping ? BID_COOLS : next.lonely >= BID_VERY_DOWN ? LONELY_COOLS : 0;
  const cools = Math.min((hourly * ms) / (60 * BID_MINUTE), COOLS_MOST - next.cooled, next.hearts);
  next.hearts -= cools;
  next.cooled += cools;
  return next;
}

const cleanBond = (raw) => {
  const bond = { ...newBond(), ...raw };
  const sane = ['hearts', 'lonely', 'seen', 'answers', 'cooled'].every((key) => Number.isFinite(bond[key]) && bond[key] >= 0);
  return sane && bond.hearts <= BOND_MOST && bond.lonely <= 1 ? bond : newBond();
};
const heartRow = (hearts) => '♥'.repeat(Math.round(hearts)) + '♡'.repeat(BOND_MOST - Math.round(hearts));

const BOND_HEART = '<path d="M12 20Q2.500 13.500 3.500 8.300 5 4 8.800 4.500 11 5 12 7.600 13 5 15.200 4.500 19 4 20.500 8.300 21.500 13.500 12 20z" fill="var(--red)"/>';
const BOND_CLOUD = '<path class="drop" d="M8 18v3"/><path class="drop" d="M12.500 18v3"/><path class="drop" d="M17 18v3"/><path d="M6.500 15.500a4 4 0 0 1 .5-8 5.500 5.500 0 0 1 10.300 1.200 3.500 3.500 0 0 1 .2 6.800z" fill="#c3cad9"/>';

features.add('bids', {
  bonds: {}, // dachi id -> its bond with you
  asking: new Map(), // dachi id -> { waited, over }: what it's hopping for, and whether you've seen to that
  front: new Set(), // whose app you're in
  ticked: null,
  savedAt: 0,

  start() {
    for (const [id, bond] of Object.entries(features.load('bids') ?? {})) this.bonds[id] = cleanBond(bond);
  },
  bond(id) {
    return (this.bonds[id] ??= { ...newBond(), seen: Date.now() });
  },
  save() {
    this.savedAt = Date.now();
    features.save('bids', this.bonds);
  },

  // You clicked it, or its app came to the front (or left it).
  agentClicked(id) {
    this.answer(id);
  },
  agentFront(id, front) {
    if (front) this.front.add(id);
    else this.front.delete(id);
    if (front) this.answer(id);
  },
  answer(id) {
    const ask = this.asking.get(id);
    const bid = ask && !ask.over ? ask : null;
    const before = this.bond(id);
    this.bonds[id] = bidAnswered(before, bid ? bid.waited : null, Date.now());
    if (bid) bid.over = true;
    if (this.bonds[id].hearts > before.hearts || this.bonds[id].lonely < before.lonely) {
      this.cheer(id, bid && bid.waited <= BID_QUICK ? 3 : 1);
    }
    this.save();
  },
  // Hearts go up from its head.
  cheer(id, many) {
    const guy = features.world.guys().find((one) => one.id === id);
    if (!guy) return;
    guy.el.querySelector('.bond-hearts')?.remove();
    const el = document.createElement('div');
    el.className = 'bond-hearts by-head';
    el.innerHTML = svgIcon(BOND_HEART).repeat(many);
    guy.el.append(el);
    setTimeout(() => el.remove(), 2200);
  },

  tick(now, guys) {
    const passed = Math.min(now - (this.ticked ?? now), TICK_MOST);
    this.ticked = now;
    const here = !['away', 'afk', 'meeting'].includes(features.me()?.activity.kind);
    for (const guy of guys) {
      if (!guy.npc) continue;
      this.listen(guy);
      const ask = this.asking.get(guy.id);
      const bid = ask && !ask.over ? ask : null;
      // On the website they only act: they don't pine.
      if (here && features.world.kept && !this.front.has(guy.id)) {
        if (bid) bid.waited += passed;
        this.bonds[guy.id] = bidIgnored(this.bond(guy.id), bid ? bid.waited : null, passed, Date.now());
      }
      this.show(guy);
    }
    if (Date.now() - this.savedAt > BID_MINUTE) this.save();
  },
  // It starts hopping, or stops.
  listen(guy) {
    const ask = this.asking.get(guy.id);
    if (guy.activity.wants) {
      if (!ask) this.asking.set(guy.id, { waited: 0, over: false });
      if (this.front.has(guy.id) && !this.asking.get(guy.id).over) this.answer(guy.id); // you're right there
    } else if (ask) {
      // Back to work without a click: you answered it somewhere else, like in a terminal.
      if (!ask.over && features.world.kept && ['thinking', 'app'].includes(guy.activity.kind)) this.answer(guy.id);
      this.asking.delete(guy.id);
    }
  },
  show(guy) {
    const { lonely } = this.bond(guy.id);
    const cloud = guy.el.querySelector('.lonely-cloud');
    if (lonely >= BID_DOWN && !cloud) {
      const el = document.createElement('div');
      el.className = 'lonely-cloud by-head';
      el.innerHTML = svgIcon(BOND_CLOUD);
      guy.el.append(el);
    } else if (lonely < BID_DOWN) cloud?.remove();
    guy.el.classList.toggle('lonely', lonely >= BID_DOWN);
    guy.down = lonely >= BID_VERY_DOWN; // guys.js
    if (!guy.down || guy.activity.done) guy.el.classList.remove('sad');
    else if (guy.mode === 'walk') guy.el.classList.add('sad');
  },
  // Point at it to see how you two are.
  tag(guy) {
    return guy.npc ? heartRow(this.bond(guy.id).hearts) : undefined;
  },
});

if (typeof module !== 'undefined') module.exports = { newBond, answered: bidAnswered, ignored: bidIgnored, cleanBond, heartRow, DOWN: BID_DOWN, VERY_DOWN: BID_VERY_DOWN };
