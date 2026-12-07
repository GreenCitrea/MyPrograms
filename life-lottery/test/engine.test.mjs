// Run: node --test life-lottery/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import {clipWindow, parseISODur, parseYouTube, pickClip} from '../clips.js';

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
const ids = (S, ...names) => names.map(n => S.blocks.find(b => b.name === n).id);

test('day rolls over at 4 AM, not midnight', () => {
  assert.equal(E.keyOf(at(8, 2)), '2026-12-07');
  assert.equal(E.keyOf(at(8, 4)), '2026-12-08');
});

test('shield blocks credit last night until noon', () => {
  const S = E.fresh(at(7, 9));
  const [bed] = ids(S, 'Bedtime');
  E.toggleBlock(S, bed, at(8, 9));
  assert.ok(S.days['2026-12-07'].done.includes(bed));
  E.toggleBlock(S, bed, at(8, 13));
  assert.ok(S.days['2026-12-08'].done.includes(bed));
});

test('streak needs 3 blocks with a Mind and a Body/Shield block', () => {
  const S = E.fresh(at(7, 9));
  const [a, b, c, g] = ids(S, 'Morning set priority', 'Study block', 'Reading block', 'Gym');
  for (const id of [a, b, c]) E.toggleBlock(S, id, at(7, 10));
  assert.equal(S.streak.count, 0, 'three Mind blocks alone do not count');
  E.toggleBlock(S, g, at(7, 11));
  assert.equal(S.streak.count, 1);
});

test('5-day milestone pays a freeze and a ticket; a freeze covers a missed day', () => {
  const S = E.fresh(at(1, 9));
  const [a, g, sk] = ids(S, 'Morning set priority', 'Gym', 'Skincare');
  for (let d = 1; d <= 5; d++) for (const id of [a, g, sk]) E.toggleBlock(S, id, at(d, 14));
  assert.equal(S.streak.count, 5);
  assert.equal(S.streak.freezes, 1);
  // Miss Dec 6, come back Dec 7 afternoon.
  E.settle(S, at(7, 14));
  assert.equal(S.streak.freezes, 0);
  assert.equal(S.streak.count, 5);
  for (const id of [a, g, sk]) E.toggleBlock(S, id, at(7, 15));
  assert.equal(S.streak.count, 6);
});

test('a missed day without a freeze resets the streak', () => {
  const S = E.fresh(at(1, 9));
  const [a, g, sk] = ids(S, 'Morning set priority', 'Gym', 'Skincare');
  for (const id of [a, g, sk]) E.toggleBlock(S, id, at(1, 14));
  E.settle(S, at(3, 14));
  assert.equal(S.streak.count, 0);
});

test('morning settle waits for last night to be claimed', () => {
  const S = E.fresh(at(1, 9));
  const [a, g, sk] = ids(S, 'Morning set priority', 'Gym', 'Skincare');
  for (const id of [a, g, sk]) E.toggleBlock(S, id, at(1, 14));
  E.settle(S, at(2, 9)); // morning after: Dec 1 still open
  assert.equal(S.streak.count, 1);
});

test('sweep pays one bonus ticket', () => {
  const S = E.fresh(at(7, 9));
  const before = S.tickets;
  for (const b of S.blocks.slice(0, 8)) E.toggleBlock(S, b.id, at(7, 14));
  assert.equal(S.tickets, before + 8 + 1);
});

test('undo returns the ticket, but not once it is pulled', () => {
  const S = E.fresh(at(7, 9)); S.tickets = 0;
  const [g] = ids(S, 'Gym');
  E.toggleBlock(S, g, at(7, 10));
  assert.equal(S.tickets, 1);
  E.pull(S, at(7, 10), seq([0.1]));
  const r = E.toggleBlock(S, g, at(7, 11));
  assert.equal(r.ok, false);
});

test('pity timer: after 5 Quick Hits the next pull is never a Quick Hit', () => {
  const S = E.fresh(at(7, 9)); S.tickets = 6;
  for (let i = 0; i < 5; i++) assert.equal(E.pull(S, at(7, 10), seq([0.01])).t, 0);
  const e = E.pull(S, at(7, 10), seq([0.01]));
  assert.notEqual(e.t, 0); assert.ok(e.forced); assert.equal(S.pity, 0);
});

test('jackpot points at the smallest funded wishlist item', () => {
  const S = E.fresh(at(7, 9)); S.jar = 130;
  const r = E.rewardFor(S, 3, at(7, 10), seq([0.5]));
  assert.match(r.text, /small wishlist item/);
});

test('rewards switch to the cozy vault at 7 PM', () => {
  const S = E.fresh(at(7, 9));
  assert.equal(E.rewardFor(S, 0, at(7, 18, 59), seq([0])).head, 'Day vault');
  assert.equal(E.rewardFor(S, 0, at(7, 19), seq([0])).head, '15 min cozy');
});

test('clips fire on Quick Hit and Double Drop, any hour unless paused', () => {
  const S = E.fresh(at(7, 9));
  assert.equal(E.clipDue(S, 0, at(7, 22)), true);
  assert.equal(E.clipDue(S, 2, at(7, 12)), false);
  S.clips.pauseAtNight = true;
  assert.equal(E.clipDue(S, 1, at(7, 22)), false);
});

test('expected value at default odds is $4.05', () => {
  assert.equal(E.expectedPerPull(E.fresh()).toFixed(2), '4.05');
});

test('graduation is flagged at 14 completions and pays a ticket', () => {
  const S = E.fresh(at(1, 9));
  const [g] = ids(S, 'Gym');
  for (let d = 1; d <= 14; d++) E.toggleBlock(S, g, new Date(2026, 11, d, 14));
  const b = S.blocks.find(x => x.id === g);
  assert.ok(E.stats(S, b, at(14, 15)).ready);
  const t = S.tickets;
  E.graduate(S, g, E.PATHS.gym, at(14, 15));
  assert.equal(S.tickets, t + 1);
  assert.equal(S.blocks.find(x => x.from === 'Gym').name, E.PATHS.gym);
});

test('clip windows are 15 to 30 seconds and inside the video', () => {
  for (const r of [0, .3, .99]) {
    const w = clipWindow(58, () => r);
    assert.ok(w.len >= 15 && w.len <= 30); assert.ok(w.end <= 58);
  }
  assert.equal(clipWindow(10, () => .5).len, 10);
});

test('clip helpers parse YouTube durations and links', () => {
  assert.equal(parseISODur('PT1M5S'), 65);
  assert.deepEqual(parseYouTube('https://youtube.com/shorts/abcdefghijk?t=12'), {id: 'abcdefghijk', t: 12});
  assert.equal(parseYouTube('https://youtu.be/abcdefghijk').id, 'abcdefghijk');
  assert.equal(parseYouTube('https://example.com/watch?v=abcdefghijk'), null);
});

test('pickClip skips hidden and recent clips', () => {
  const c = {pool: [{id: 'a', dur: 40}, {id: 'b', dur: 40}, {id: 'c', dur: 40}], blocked: ['a'], recent: ['b'], favs: []};
  assert.equal(pickClip(c, () => 0).item.id, 'c');
  assert.equal(c.recent[0], 'c');
});

test('migrate fills new fields on older saves', () => {
  const old = E.fresh(); delete old.clips; old.history = [{n: 1, t: 0, amt: 2, rw: '<b>Day vault:</b> nap'}];
  const S = E.migrate(old);
  assert.ok(S.clips.queries.length);
  assert.equal(S.history[0].reward.text, 'Day vault: nap');
});
