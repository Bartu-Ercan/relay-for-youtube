import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, parseRelease } from '../src/version.js';

test('isNewer compares dotted versions numerically', () => {
  assert.equal(isNewer('1.3.0', '1.2.0'), true);
  assert.equal(isNewer('1.10.0', '1.9.3'), true);
  assert.equal(isNewer('v2.0', '1.9.9'), true);
  assert.equal(isNewer('1.2.0', '1.2.0'), false);
  assert.equal(isNewer('1.2', '1.2.0'), false);
  assert.equal(isNewer('1.1.9', '1.2.0'), false);
  assert.equal(isNewer('garbage', '1.2.0'), false);
});

test('parseRelease reads the GitHub latest-release answer', () => {
  assert.deepEqual(parseRelease({ tag_name: 'v1.3.0', html_url: 'https://github.com/x/y/releases/tag/v1.3.0', draft: false }),
    { version: '1.3.0', url: 'https://github.com/x/y/releases/tag/v1.3.0' });
  assert.equal(parseRelease({ tag_name: 'v1.3.0', html_url: 'https://evil.example/x' }), null);
  assert.equal(parseRelease({ message: 'Not Found' }), null);
  assert.equal(parseRelease(null), null);
});
