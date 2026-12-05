import { test } from 'node:test';
import assert from 'node:assert/strict';
import { achievements } from './achievements.ts';
import type { Night } from './stats.ts';

const n = (gameId: string, playedOn: string, playerId: string, net: number, extra: Partial<Night> = {}): Night =>
  ({ gameId, playedOn, closedAt: null, playerId, name: playerId, totalIn: 100, rebuys: 0, net, gameType: 'cash', ...extra });

test('achievements from closed nights', () => {
  const all: Night[] = [];
  // dana wins 3 cash nights in a row, one of them after a rebuy; ron wins night 4
  for (const [i, d] of ['2026-01-01', '2026-01-08', '2026-01-15'].entries()) {
    all.push(n(`g${i}`, d, 'dana', 100 + i * 50, i === 1 ? { rebuys: 1 } : {}), n(`g${i}`, d, 'ron', -(100 + i * 50)));
  }
  all.push(n('g3', '2026-01-22', 'dana', -40), n('g3', '2026-01-22', 'ron', 40));
  all.push(n('t1', '2026-01-29', 'dana', 200, { gameType: 'tournament', place: 1 }), n('t1', '2026-01-29', 'ron', -100, { gameType: 'tournament', place: 2 }));
  const d = Object.fromEntries(achievements('dana', all, 2).map(x => [x.key, x]));
  assert.ok(d.first.got && d.streak3.got && d.comeback.got && d.champ.got && d.bignight.got);
  assert.equal(d.host.got, false); assert.equal(d.host.progress, '2/5');
  assert.equal(d.vet.progress, '5/25');
  const r = Object.fromEntries(achievements('ron', all, 5).map(x => [x.key, x]));
  assert.ok(r.first.got && r.host.got);
  assert.equal(r.streak3.progress, '1/3');
  assert.equal(r.champ.got, false);
  assert.equal(r.bignight.got, false);
});

test('a cash night where nobody is up has no winner', () => {
  const all = [n('g', '2026-02-01', 'a', 0), n('g', '2026-02-01', 'b', 0)];
  assert.equal(achievements('a', all, 0).find(x => x.key === 'first')!.got, false);
});
