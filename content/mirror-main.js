// Runs in YouTube's page (world: MAIN) after src/mirror-core.js.
// When this tab plays on the watch account, it copies two signals to the browse account so that
// account's recommendations keep learning: videos really watched, and likes/dislikes.
// The video plays once, here; only YouTube's own reports and rating calls are repeated.
(() => {
  const { WatchTracker, statsUrl, videoIdFrom, likeAction, decodeBody, withAccount, makeCpn } = globalThis.RelayMirrorCore;
  const nativeFetch = window.fetch.bind(window); // Relay's own calls must not pass through the wrapper below
  const tracker = new WatchTracker();
  const sessions = new Map(); // videoId -> Promise<{ cpn, playback, watchtime } | null>
  let settings = null;

  document.addEventListener('relay:settings', (event) => {
    try { settings = JSON.parse(event.detail); } catch { settings = null; }
    pinLocation();
  });
  document.dispatchEvent(new CustomEvent('relay:hello'));

  const pageAccount = () => Number(window.ytcfg?.get?.('SESSION_INDEX') ?? 0);
  const knownAccount = () => {
    const index = window.ytcfg?.get?.('SESSION_INDEX');
    return index === undefined || index === null || index === '' ? null : Number(index);
  };

  // Keep this tab's account in its address. YouTube drops `authuser` after loading, and without it a
  // reload would follow Relay's rules (a video page goes to the watch account) instead of staying put.
  const { pushState, replaceState } = history;
  const pinned = (url) => (settings?.enabled ? withAccount(url ?? location.href, location.href, knownAccount()) : null);
  history.pushState = function relayPushState(state, title, url) {
    return pushState.call(this, state, title, pinned(url) ?? url);
  };
  history.replaceState = function relayReplaceState(state, title, url) {
    return replaceState.call(this, state, title, pinned(url) ?? url);
  };
  function pinLocation() {
    const url = pinned(location.href);
    if (url) replaceState.call(history, history.state, '', url);
  }
  document.addEventListener('yt-navigate-finish', pinLocation);
  document.addEventListener('DOMContentLoaded', pinLocation);
  const mirroring = () => Boolean(settings?.enabled && settings.mirrorHistory
    && settings.browseIndex !== settings.watchIndex && pageAccount() === settings.watchIndex);

  const cookie = (name) => document.cookie.split('; ').find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

  async function authorization() {
    const sapisid = cookie('SAPISID') ?? cookie('__Secure-3PAPISID');
    if (!sapisid) return null;
    const time = Math.floor(Date.now() / 1000);
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${time} ${sapisid} ${location.origin}`));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `SAPISIDHASH ${time}_${hex}`;
  }

  /** Calls YouTube's own API as `account` (the index Google gives each signed-in account). */
  async function innertube(path, payload, account) {
    const auth = await authorization();
    if (!auth) return null;
    return nativeFetch(`/youtubei/v1/${path}?prettyPrint=false`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth,
        'X-Goog-AuthUser': String(account),
        'X-Origin': location.origin,
      },
      body: JSON.stringify({ context: window.ytcfg.get('INNERTUBE_CONTEXT'), ...payload }),
    });
  }

  /** Tells content/bridge.js what was copied, for the popup's "last copied" line. */
  function announce(kind, videoId, ok) {
    const title = document.querySelector('ytd-watch-metadata h1')?.textContent?.trim()
      || document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '');
    document.dispatchEvent(new CustomEvent('relay:mirrored', { detail: JSON.stringify({ kind, videoId, ok, title }) }));
  }

  /** The player data YouTube gives `account` for a video; its stats URLs are tied to that account. */
  async function openSession(videoId, account) {
    const res = await innertube('player', { videoId }, account);
    if (!res?.ok) return null;
    const tracking = (await res.json()).playbackTracking;
    const playback = tracking?.videostatsPlaybackUrl?.baseUrl;
    const watchtime = tracking?.videostatsWatchtimeUrl?.baseUrl;
    return playback && watchtime ? { cpn: makeCpn(), playback, watchtime } : null;
  }

  const ping = (url) => nativeFetch(url, { credentials: 'include', mode: 'no-cors', keepalive: true }).catch(() => {});

  async function report(event) {
    let session = sessions.get(event.videoId);
    if (!session) {
      if (event.type !== 'mark') return;
      session = openSession(event.videoId, settings.browseIndex).catch(() => null);
      sessions.set(event.videoId, session);
    }
    const s = await session;
    if (!s) {
      if (event.type === 'mark') announce('watch', event.videoId, false);
      return;
    }
    if (event.type === 'mark') await ping(statsUrl(s.playback, { cpn: s.cpn, cmt: event.et }));
    await ping(statsUrl(s.watchtime, { cpn: s.cpn, cmt: event.et, st: event.st, et: event.et }));
    if (event.type === 'mark') announce('watch', event.videoId, true);
  }

  async function mirrorLike({ action, videoId }) {
    const res = await innertube(`like/${action}`, { target: { videoId } }, settings.browseIndex).catch(() => null);
    announce(action, videoId, Boolean(res?.ok));
  }

  /** Watches YouTube's own rating calls; after one succeeds here, it is repeated for the browse account. */
  function watchRating(url, bodyPromise, responsePromise) {
    Promise.all([bodyPromise.then(decodeBody), responsePromise]).then(([body, ok]) => {
      const like = ok && likeAction(url, body);
      if (like) mirrorLike(like);
    }).catch(() => {});
  }

  window.fetch = function relayFetch(input, init) {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes('/youtubei/v1/like/') || !mirroring()) return nativeFetch(input, init);
    // Read the body before the request consumes it. YouTube passes a Request with a gzipped body.
    const body = init?.body !== undefined ? Promise.resolve(init.body)
      : input instanceof Request ? input.clone().arrayBuffer() : Promise.resolve(undefined);
    const response = nativeFetch(input, init);
    watchRating(url, body, response.then((r) => r.ok));
    return response;
  };

  const xhrUrls = new WeakMap();
  const { open, send } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function relayOpen(method, url, ...rest) {
    xhrUrls.set(this, String(url));
    return open.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function relaySend(body) {
    const url = xhrUrls.get(this);
    if (url?.includes('/youtubei/v1/like/') && mirroring()) {
      const done = new Promise((resolve) => this.addEventListener('loadend', () => resolve(this.status >= 200 && this.status < 300)));
      watchRating(url, Promise.resolve(body), done);
    }
    return send.call(this, body);
  };

  function onMedia(event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || !video.closest('#movie_player, #shorts-player')) return;
    if (!mirroring() || video.closest('.ad-showing')) return;
    const videoId = videoIdFrom(location.href);
    if (!videoId) return;
    const result = tracker.sample({
      videoId,
      time: video.currentTime,
      duration: video.duration,
      playing: !video.paused && !video.ended,
      ended: video.ended,
    });
    if (result) report(result);
  }

  // Media events don't bubble, so listen in the capture phase.
  for (const type of ['timeupdate', 'seeked', 'ended']) document.addEventListener(type, onMedia, true);
})();
