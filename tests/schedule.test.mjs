import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../src/schedule.mjs';

const now = new Date(2026, 0, 2, 23, 9, 59);
const params = { now, config: { start: { hour: 23 } } };
const id = 'night-' + now.toISOString().slice(0, 16).toLowerCase().replace(':', '-');
const state = { id, restarts: 0, date: '2026-01-02' };
test('The first ten local minutes produce one UTC-stamped shift per day', () => {
  const expected = { id, action: 'start', state };
  assert.deepEqual(decide(params), expected);
  assert.match(id, /^[a-z0-9-]+$/);
  assert.deepEqual(decide({ ...params, state, finished: true }), { action: 'skip' });
  assert.deepEqual(decide({ ...params, state: { ...state, date: '2026-01-01' }, finished: true }), expected);
  for (const at of [new Date(2026, 0, 2, 23, 10), new Date(2026, 0, 2, 22, 0)])
    assert.deepEqual(decide({ ...params, now: at }), { action: 'skip' });
});
test('Live shifts keep their lock and interrupted shifts resume outside the window', () => {
  const input = { ...params, state, now: new Date(2026, 0, 3, 6, 0) };
  assert.deepEqual(decide({ ...input, alive: true }), { action: 'skip' });
  assert.deepEqual(decide(input), { action: 'resume', id, state: { ...state, restarts: 1 } });
  assert.equal(state.restarts, 0);
  assert.deepEqual(decide({ ...input, state: { ...state, restarts: 5 } }), { action: 'stop' });
});
