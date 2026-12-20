// Runs in YouTube's page (world: MAIN) after src/mirror-core.js.
// When this tab plays on the watch account and a video is really watched, it records the same
// watch on the browse account, so that account's recommendations keep learning. Nothing else
// is sent: the video plays once, here.
(() => {
  const { WatchTracker, statsUrl, videoIdFrom, makeCpn } = globalThis.RelayMirrorCore;
  const tracker = new WatchTracker();
  const sessions = new Map(); // videoId -> Promise<{ cpn, playback, watchtime } | null>
  let settings = null;

  document.addEventListener('relay:settings', (event) => {
    try { settings = JSON.parse(event.detail); } catch { settings = null; }
  });
  document.dispatchEvent(new CustomEvent('relay:hello'));

  const pageAccount = () => Number(window.ytcfg?.get?.('SESSION_INDEX') ?? 0);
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

  /** Asks YouTube for the video's player data as the given account; its stats URLs are tied to that account. */
  async function openSession(videoId, account) {
    const auth = await authorization();
    if (!auth) return null;
    const res = await fetch('/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth,
        'X-Goog-AuthUser': String(account),
        'X-Origin': location.origin,
      },
      body: JSON.stringify({ context: window.ytcfg.get('INNERTUBE_CONTEXT'), videoId }),
    });
    if (!res.ok) return null;
    const tracking = (await res.json()).playbackTracking;
    const playback = tracking?.videostatsPlaybackUrl?.baseUrl;
    const watchtime = tracking?.videostatsWatchtimeUrl?.baseUrl;
    return playback && watchtime ? { cpn: makeCpn(), playback, watchtime } : null;
  }

  const ping = (url) => fetch(url, { credentials: 'include', mode: 'no-cors', keepalive: true }).catch(() => {});

  async function report(event) {
    let session = sessions.get(event.videoId);
    if (!session) {
      if (event.type !== 'mark') return;
      session = openSession(event.videoId, settings.browseIndex).catch(() => null);
      sessions.set(event.videoId, session);
    }
    const s = await session;
    if (!s) return;
    if (event.type === 'mark') await ping(statsUrl(s.playback, { cpn: s.cpn, cmt: event.et }));
    await ping(statsUrl(s.watchtime, { cpn: s.cpn, cmt: event.et, st: event.st, et: event.et }));
  }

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
