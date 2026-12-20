import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// mirror-core.js is a classic script (it runs in YouTube's page), so load it the way the page does.
const sandbox = { URL, TextEncoder, TextDecoder, DecompressionStream, Blob, Response, ArrayBuffer, Uint8Array };
vm.runInNewContext(readFileSync(new URL('../src/mirror-core.js', import.meta.url), 'utf8'), sandbox);
const { WatchTracker, statsUrl, videoIdFrom, makeCpn } = sandbox.RelayMirrorCore;

const play = (tracker, from, to, { videoId = 'v1', duration = 600, step = 0.25 } = {}) => {
  const events = [];
  for (let t = from; t <= to + 1e-9; t += step) {
    const e = tracker.sample({ videoId, time: t, duration, playing: true, ended: false });
    if (e) events.push(e);
  }
  return events;
};

test('marks a video once after 30 seconds of real playback', () => {
  const tracker = new WatchTracker();
  assert.deepEqual(play(tracker, 0, 29.5), []);
  const [mark] = play(tracker, 29.75, 31);
  assert.equal(mark.type, 'mark');
  assert.equal(mark.videoId, 'v1');
  assert.equal(mark.st, 0);
  assert.ok(mark.et >= 30 && mark.et < 30.5);
  assert.deepEqual(play(tracker, 31.25, 40).filter((e) => e.type === 'mark'), []);
});

test('short videos need half their length', () => {
  const tracker = new WatchTracker();
  assert.deepEqual(play(tracker, 0, 19, { duration: 40 }), []);
  assert.equal(play(tracker, 19.25, 21, { duration: 40 })[0].type, 'mark');
});

test('seeking ahead does not count as watching', () => {
  const tracker = new WatchTracker();
  play(tracker, 0, 10);
  assert.deepEqual(play(tracker, 300, 315), []);
  assert.equal(play(tracker, 315.25, 322)[0].type, 'mark');
});

test('paused samples do not count', () => {
  const tracker = new WatchTracker();
  play(tracker, 0, 20);
  for (let i = 0; i < 100; i++) assert.equal(tracker.sample({ videoId: 'v1', time: 20, duration: 600, playing: false, ended: false }), null);
  assert.deepEqual(play(tracker, 20.25, 29), []);
});

test('a new video starts from zero', () => {
  const tracker = new WatchTracker();
  play(tracker, 0, 25);
  assert.deepEqual(play(tracker, 0, 25, { videoId: 'v2' }), []);
});

test('after the mark, reports watch time every minute and at the end', () => {
  const tracker = new WatchTracker();
  play(tracker, 0, 31);
  const progress = play(tracker, 31.25, 95).filter((e) => e.type === 'progress');
  assert.equal(progress.length, 1);
  assert.ok(progress[0].et - progress[0].st >= 60);
  const end = tracker.sample({ videoId: 'v1', time: 100, duration: 100, playing: false, ended: true });
  assert.equal(end.type, 'progress');
  assert.equal(end.et, 100);
});

test('skipping to the end does not count', () => {
  const tracker = new WatchTracker();
  const events = [...play(tracker, 0, 10, { duration: 100 }), ...play(tracker, 95, 99.75, { duration: 100 })];
  events.push(tracker.sample({ videoId: 'v1', time: 100, duration: 100, playing: false, ended: true }));
  assert.deepEqual(events.filter(Boolean), []);
});

test('statsUrl sets the fields the player sends', () => {
  const base = 'https://s.youtube.com/api/stats/watchtime?docid=v1&len=120.5&ei=x';
  const u = new URL(statsUrl(base, { cpn: 'c'.repeat(16), cmt: 42.27, st: 10, et: 42.27 }));
  assert.equal(u.searchParams.get('ver'), '2');
  assert.equal(u.searchParams.get('cpn'), 'cccccccccccccccc');
  assert.equal(u.searchParams.get('cmt'), '42.3');
  assert.equal(u.searchParams.get('st'), '10.0');
  assert.equal(u.searchParams.get('et'), '42.3');
  assert.equal(u.searchParams.get('el'), 'detailpage');
  assert.equal(u.searchParams.get('docid'), 'v1');
  assert.equal(new URL(statsUrl(base, { cpn: 'x', cmt: 1 })).searchParams.has('st'), false);
});

test('videoIdFrom and makeCpn', () => {
  assert.equal(videoIdFrom('https://www.youtube.com/watch?v=abc123&t=1'), 'abc123');
  assert.equal(videoIdFrom('https://www.youtube.com/shorts/xyz789'), 'xyz789');
  assert.equal(videoIdFrom('https://www.youtube.com/feed/history'), null);
  assert.match(makeCpn(), /^[A-Za-z0-9_-]{16}$/);
});

test('content/bridge.js defaults match src/settings.js', async () => {
  const { DEFAULTS } = await import('../src/settings.js');
  const src = readFileSync(new URL('../content/bridge.js', import.meta.url), 'utf8');
  const bridge = vm.runInNewContext(`(${src.match(/const DEFAULTS = (\{[^}]+\})/)[1]})`);
  for (const [key, value] of Object.entries(bridge)) assert.equal(value, DEFAULTS[key], key);
});

test('likeAction recognises YouTube rating calls', () => {
  const { likeAction } = sandbox.RelayMirrorCore;
  const body = JSON.stringify({ context: {}, target: { videoId: 'abc' } });
  assert.deepEqual({ ...likeAction('https://www.youtube.com/youtubei/v1/like/like?prettyPrint=false', body) }, { action: 'like', videoId: 'abc' });
  assert.deepEqual({ ...likeAction('/youtubei/v1/like/removelike', body) }, { action: 'removelike', videoId: 'abc' });
  assert.deepEqual({ ...likeAction('/youtubei/v1/like/dislike', body) }, { action: 'dislike', videoId: 'abc' });
  assert.equal(likeAction('/youtubei/v1/next', body), null);
  assert.equal(likeAction('/youtubei/v1/like/like', 'not json'), null);
  assert.equal(likeAction('/youtubei/v1/like/like', JSON.stringify({ target: {} })), null);
  assert.equal(likeAction('/youtubei/v1/like/like', undefined), null);
});

test('decodeBody reads plain and gzip-compressed request bodies', async () => {
  const { decodeBody } = sandbox.RelayMirrorCore;
  const { gzipSync } = await import('node:zlib');
  const json = JSON.stringify({ target: { videoId: 'abc' } });
  assert.equal(await decodeBody(json), json);
  assert.equal(await decodeBody(new TextEncoder().encode(json)), json);
  assert.equal(await decodeBody(new Uint8Array(gzipSync(json))), json);
  const gz = gzipSync(json);
  assert.equal(await decodeBody(gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength)), json);
  assert.equal(await decodeBody(new Blob([gz])), json);
  assert.equal(await decodeBody(undefined), undefined);
  assert.equal(await decodeBody(new Uint8Array([0x1f, 0x8b, 1, 2, 3])), undefined);
});

test('withAccount keeps the tab account in YouTube page addresses', () => {
  const { withAccount } = sandbox.RelayMirrorCore;
  const base = 'https://www.youtube.com/';
  assert.equal(withAccount('/watch?v=abc', base, 0), 'https://www.youtube.com/watch?v=abc&authuser=0');
  assert.equal(withAccount('https://www.youtube.com/', base, 1), 'https://www.youtube.com/?authuser=1');
  assert.equal(withAccount('/feed/subscriptions#x', base, 2), 'https://www.youtube.com/feed/subscriptions?authuser=2#x');
  assert.equal(withAccount('/watch?v=abc&authuser=1', base, 0), null, 'an explicit account wins');
  assert.equal(withAccount('https://accounts.google.com/x', base, 0), null);
  assert.equal(withAccount('/signin?x=1', base, 0), null);
  assert.equal(withAccount('/embed/abc', base, 0), null);
  assert.equal(withAccount(undefined, base, 0), null);
  assert.equal(withAccount('/watch?v=abc', base, null), null);
});
