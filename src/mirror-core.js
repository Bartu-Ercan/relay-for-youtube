// Decides when a video counts as watched, and builds YouTube's playback statistics URLs.
// Classic script: it runs in YouTube's page (world: MAIN) before content/mirror-main.js,
// and the tests load it with node:vm. It defines one global, RelayMirrorCore.
(function (root) {
  const CPN_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
  const MIN_SECONDS = 30; // or half the video, whichever is shorter
  const MIN_FRACTION = 0.5;
  const REPORT_EVERY = 60; // seconds of watching between watch-time reports
  const MAX_STEP = 4; // a bigger jump between samples is a seek, not playback

  /** Client playback nonce, the id YouTube's player gives each playback. */
  function makeCpn(random = Math.random) {
    return Array.from({ length: 16 }, () => CPN_ALPHABET[Math.floor(random() * 64)]).join('');
  }

  /** A videostats playback/watchtime URL filled in the way yt-dlp's --mark-watched does. */
  function statsUrl(baseUrl, { cpn, cmt, st, et }) {
    const url = new URL(baseUrl);
    url.searchParams.set('ver', '2');
    url.searchParams.set('cpn', cpn);
    url.searchParams.set('cmt', Number(cmt).toFixed(1));
    url.searchParams.set('el', 'detailpage'); // otherwise YouTube treats it as a Short
    if (st !== undefined) {
      url.searchParams.set('st', Number(st).toFixed(1));
      url.searchParams.set('et', Number(et).toFixed(1));
    }
    return url.href;
  }

  function videoIdFrom(href) {
    try {
      const url = new URL(href);
      if (url.pathname === '/watch') return url.searchParams.get('v');
      const shorts = url.pathname.match(/^\/shorts\/([\w-]+)/);
      return shorts ? shorts[1] : null;
    } catch {
      return null;
    }
  }

  /**
   * The text of a request body. YouTube gzips its API request bodies, so gzip is unpacked.
   * @returns {Promise<string|undefined>} undefined when the body can't be read
   */
  async function decodeBody(body) {
    if (body === undefined || body === null) return undefined;
    if (typeof body === 'string') return body;
    let bytes;
    if (body instanceof Blob) bytes = new Uint8Array(await body.arrayBuffer());
    else if (body instanceof ArrayBuffer) bytes = new Uint8Array(body);
    else if (ArrayBuffer.isView(body)) bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    else return undefined;
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes);
    try {
      return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } catch {
      return undefined;
    }
  }

  const PAGE_PATHS = /^\/($|watch$|shorts\/|feed\/|results|@|channel\/|c\/|user\/|playlist|hashtag\/)/;

  /**
   * The same YouTube page address with the tab's account in it (`authuser`), so a reload,
   * a duplicated tab or a restored session opens on the same account. YouTube removes the
   * parameter after loading; Relay puts it back.
   * @returns {string|null} null when the address should stay as it is
   */
  function withAccount(url, base, index) {
    if (url === undefined || url === null || index === null || index === undefined) return null;
    let target;
    try {
      target = new URL(url, base);
    } catch {
      return null;
    }
    if (target.origin !== new URL(base).origin || !PAGE_PATHS.test(target.pathname)) return null;
    if (target.searchParams.has('authuser')) return null;
    target.searchParams.set('authuser', String(index));
    return target.href;
  }

  /**
   * Recognises YouTube's own like / remove-like / dislike API calls.
   * @returns {{action: 'like'|'removelike'|'dislike', videoId: string} | null}
   */
  function likeAction(url, bodyText) {
    const match = String(url).match(/\/youtubei\/v1\/like\/(like|removelike|dislike)(?:[?#]|$)/);
    if (!match || typeof bodyText !== 'string') return null;
    try {
      const videoId = JSON.parse(bodyText)?.target?.videoId;
      return typeof videoId === 'string' && videoId ? { action: match[1], videoId } : null;
    } catch {
      return null;
    }
  }

  /**
   * Feed it a sample of the player a few times a second. It returns
   * { type: 'mark', videoId, st, et } once real playback passes the threshold, then
   * { type: 'progress', videoId, st, et } for each further stretch of watching.
   * st/et are media times in seconds. Seeking and pausing never count as watching.
   */
  class WatchTracker {
    sample({ videoId, time, duration, playing, ended }) {
      if (videoId !== this.videoId) {
        Object.assign(this, { videoId, last: null, played: 0, marked: false, segStart: time });
      }
      const last = this.last;
      this.last = time;
      if (last === null) return null;

      const delta = time - last;
      if (ended) {
        if (!this.marked || time - this.segStart < 1) return null;
        return this.#report('progress', time);
      }
      if (delta > MAX_STEP || delta < -0.5) {
        const flush = this.marked && last - this.segStart >= 1 ? this.#report('progress', last) : null;
        this.segStart = time;
        return flush;
      }
      if (!playing || delta <= 0) return null;

      this.played += delta;
      const need = duration > 0 ? Math.min(MIN_SECONDS, duration * MIN_FRACTION) : MIN_SECONDS;
      if (!this.marked && this.played >= need) {
        this.marked = true;
        return this.#report('mark', time);
      }
      if (this.marked && time - this.segStart >= REPORT_EVERY) return this.#report('progress', time);
      return null;
    }

    #report(type, et) {
      const event = { type, videoId: this.videoId, st: this.segStart, et };
      this.segStart = et;
      return event;
    }
  }

  root.RelayMirrorCore = { makeCpn, statsUrl, videoIdFrom, likeAction, decodeBody, withAccount, WatchTracker };
})(globalThis);
