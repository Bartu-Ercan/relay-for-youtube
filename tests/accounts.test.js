import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseListAccounts } from '../src/accounts.js';

test('parses accounts with their session index', () => {
  const text = JSON.stringify(['gaia.l.a.r', [
    ['gaia.l.a', 1, 'Ada', 'ada@x.com', 'https://p/1', 1, 1, 0, null, 1, '111'],
    ['gaia.l.a', 1, 'Bo', 'bo@x.com', 'https://p/2', 1, 1, 1, null, 1, '222'],
  ]]);
  assert.deepEqual(parseListAccounts(text), [
    { index: 0, name: 'Ada', email: 'ada@x.com', photo: 'https://p/1' },
    { index: 1, name: 'Bo', email: 'bo@x.com', photo: 'https://p/2' },
  ]);
});

test('falls back to list order when index slot is missing', () => {
  const text = JSON.stringify(['gaia.l.a.r', [['gaia.l.a', 1, 'Ada', 'ada@x.com', '']]]);
  assert.deepEqual(parseListAccounts(text), [{ index: 0, name: 'Ada', email: 'ada@x.com', photo: '' }]);
});

test('garbage or empty input yields no accounts', () => {
  assert.deepEqual(parseListAccounts('<html>'), []);
  assert.deepEqual(parseListAccounts(JSON.stringify(['gaia.l.a.r', []])), []);
  assert.deepEqual(parseListAccounts(''), []);
});
