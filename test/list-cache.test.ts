import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCacheStale, LIST_MAX_AGE_MS } from '../src/main/shield/list-cache';

test('cache das listas vale por um dia', () => {
  const now = 10 * LIST_MAX_AGE_MS;
  assert.equal(isCacheStale(null, now), true);
  assert.equal(isCacheStale(now - 60_000, now), false);
  assert.equal(isCacheStale(now - LIST_MAX_AGE_MS - 1, now), true);
});
