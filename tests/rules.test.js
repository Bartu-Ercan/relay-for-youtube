import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRules, authuserOf, isWatchUrl, accountsRule, withAuthuser, RULE_IDS, ACCOUNTS_RULE_ID, WATCH_RE, BROWSE_RE, HAS_AUTHUSER_RE } from '../src/rules.js';

const on = { enabled: true, browseIndex: 0, watchIndex: 1 };
const re = (s) => new RegExp(s);

test('no rules when disabled or indexes equal', () => {
  assert.deepEqual(buildRules({ ...on, enabled: false }), []);
  assert.deepEqual(buildRules({ ...on, watchIndex: 0 }), []);
});

test('three prioritised rules when enabled', () => {
  const rules = buildRules(on);
  assert.deepEqual(rules.map((r) => r.id), RULE_IDS);
  const [allow, watch, browse] = rules;
  assert.equal(allow.action.type, 'allow');
  assert.ok(allow.priority > watch.priority && watch.priority > browse.priority);
  assert.deepEqual(watch.action.redirect.transform.queryTransform.addOrReplaceParams, [{ key: 'authuser', value: '1' }]);
  assert.deepEqual(browse.action.redirect.transform.queryTransform.addOrReplaceParams, [{ key: 'authuser', value: '0' }]);
  for (const r of rules) assert.deepEqual(r.condition.resourceTypes, ['main_frame']);
});

test('watch pattern', () => {
  for (const u of ['https://www.youtube.com/watch?v=x', 'https://youtube.com/shorts/x', 'https://m.youtube.com/watch?v=x&list=y'])
    assert.ok(re(WATCH_RE).test(u), u);
  for (const u of ['https://www.youtube.com/feed/subscriptions', 'https://www.youtube.com/', 'https://music.youtube.com/watch?v=x'])
    assert.ok(!re(WATCH_RE).test(u), u);
});

test('browse pattern skips sign-in, embeds and redirects', () => {
  for (const u of ['https://www.youtube.com/', 'https://www.youtube.com/?x=1', 'https://www.youtube.com/feed/subscriptions',
    'https://www.youtube.com/results?search_query=a', 'https://www.youtube.com/@kanal', 'https://www.youtube.com/channel/UC1',
    'https://www.youtube.com/playlist?list=1', 'https://youtube.com'])
    assert.ok(re(BROWSE_RE).test(u), u);
  for (const u of ['https://www.youtube.com/signin?x', 'https://www.youtube.com/logout', 'https://www.youtube.com/embed/x',
    'https://www.youtube.com/redirect?q=1', 'https://www.youtube.com/watch?v=x'])
    assert.ok(!re(BROWSE_RE).test(u), u);
});

test('existing authuser is left alone', () => {
  assert.ok(re(HAS_AUTHUSER_RE).test('https://www.youtube.com/watch?v=x&authuser=0'));
  assert.ok(re(HAS_AUTHUSER_RE).test('https://www.youtube.com/?authuser=2'));
  assert.ok(!re(HAS_AUTHUSER_RE).test('https://www.youtube.com/watch?v=authuser'));
});

test('authuserOf and isWatchUrl', () => {
  assert.equal(authuserOf('https://www.youtube.com/watch?v=x&authuser=2'), 2);
  assert.equal(authuserOf('https://www.youtube.com/watch?v=x'), null);
  assert.equal(authuserOf('not a url'), null);
  assert.ok(isWatchUrl('https://www.youtube.com/shorts/abc'));
  assert.ok(!isWatchUrl('https://www.youtube.com/'));
});

test('account list request drops the Origin header, only for this extension', () => {
  const rule = accountsRule('abcdefghijklmnop');
  assert.equal(rule.id, ACCOUNTS_RULE_ID);
  assert.ok(!RULE_IDS.includes(ACCOUNTS_RULE_ID));
  assert.deepEqual(rule.action, { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] });
  assert.deepEqual(rule.condition.initiatorDomains, ['abcdefghijklmnop']);
  assert.equal(rule.condition.urlFilter, '|https://accounts.google.com/ListAccounts');
  assert.deepEqual(rule.condition.resourceTypes, ['xmlhttprequest']);
});

test('withAuthuser pins video links to an account', () => {
  assert.equal(withAuthuser('https://www.youtube.com/watch?v=abc&pp=x', 1), 'https://www.youtube.com/watch?v=abc&pp=x&authuser=1');
  assert.equal(withAuthuser('https://www.youtube.com/watch?v=abc&authuser=1', 0), 'https://www.youtube.com/watch?v=abc&authuser=0');
  assert.equal(withAuthuser('https://youtube.com/shorts/abc', 2), 'https://youtube.com/shorts/abc?authuser=2');
  assert.equal(withAuthuser('https://youtu.be/abc?t=42', 1), 'https://www.youtube.com/watch?v=abc&t=42&authuser=1');
  assert.equal(withAuthuser('https://www.youtube.com/watch?v=abc', 1, 95.7), 'https://www.youtube.com/watch?v=abc&authuser=1&t=95s');
  assert.equal(withAuthuser('https://www.youtube.com/feed/subscriptions', 1), null);
  assert.equal(withAuthuser('https://example.com/watch?v=abc', 1), null);
  assert.equal(withAuthuser('not a url', 1), null);
});
