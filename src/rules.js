// Pure helpers that turn the user's settings into declarativeNetRequest rules.
// The regexes run both in Chrome's RE2 engine and in JS tests, so keep them RE2-safe (no lookarounds).

const HOST = '^https://(www\\.|m\\.)?youtube\\.com';

/** Full page loads of a video: /watch?v=… and /shorts/… */
export const WATCH_RE = `${HOST}/(watch[?/]|shorts/)`;

/** Pages you browse on: home, feeds, search, channels, playlists. Sign-in, embeds and redirects never match. */
export const BROWSE_RE = `${HOST}/?($|[?#]|feed/|results|@|channel/|c/|user/|playlist)`;

/** Any YouTube URL that already names an account. */
export const HAS_AUTHUSER_RE = `${HOST}/[^#]*[?&]authuser=`;

export const RULE_IDS = [1, 2, 3];

/** Always-on rule that lets the popup read the signed-in accounts. */
export const ACCOUNTS_RULE_ID = 10;

const MAIN_FRAME = ['main_frame'];

const redirectTo = (index) => ({
  type: 'redirect',
  redirect: { transform: { queryTransform: { addOrReplaceParams: [{ key: 'authuser', value: String(index) }] } } },
});

/**
 * @param {{enabled: boolean, browseIndex: number, watchIndex: number}} settings
 * @returns {chrome.declarativeNetRequest.Rule[]}
 */
export function buildRules({ enabled, browseIndex, watchIndex }) {
  if (!enabled || browseIndex === watchIndex) return [];
  return [
    { id: 1, priority: 3, action: { type: 'allow' }, condition: { regexFilter: HAS_AUTHUSER_RE, resourceTypes: MAIN_FRAME } },
    { id: 2, priority: 2, action: redirectTo(watchIndex), condition: { regexFilter: WATCH_RE, resourceTypes: MAIN_FRAME } },
    { id: 3, priority: 1, action: redirectTo(browseIndex), condition: { regexFilter: BROWSE_RE, resourceTypes: MAIN_FRAME } },
  ];
}

/**
 * Google answers 403 to a ListAccounts request that carries `Origin: chrome-extension://…`,
 * so drop that header for this extension's own request and nothing else.
 * @param {string} extensionId
 */
export function accountsRule(extensionId) {
  return {
    id: ACCOUNTS_RULE_ID,
    priority: 1,
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] },
    condition: {
      urlFilter: '|https://accounts.google.com/ListAccounts',
      initiatorDomains: [extensionId],
      resourceTypes: ['xmlhttprequest'],
    },
  };
}

/** @returns {number|null} the account index a YouTube URL is pinned to. */
export function authuserOf(url) {
  try {
    const value = new URL(url).searchParams.get('authuser');
    return value !== null && /^\d+$/.test(value) ? Number(value) : null;
  } catch {
    return null;
  }
}

export function isWatchUrl(url) {
  return new RegExp(WATCH_RE).test(url);
}

/**
 * A video link pinned to an account, for opening it on purpose (the context menu).
 * youtu.be short links become /watch links; `seconds` resumes playback there.
 * @returns {string|null} null when the link isn't a YouTube video
 */
export function withAuthuser(link, index, seconds) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.hostname === 'youtu.be') {
    const id = url.pathname.slice(1);
    if (!id) return null;
    const watch = new URL('https://www.youtube.com/watch');
    watch.searchParams.set('v', id);
    for (const [key, value] of url.searchParams) watch.searchParams.set(key, value);
    url = watch;
  }
  if (!isWatchUrl(url.href)) return null;
  if (seconds !== undefined) url.searchParams.delete('t');
  url.searchParams.set('authuser', String(index));
  if (seconds !== undefined) url.searchParams.set('t', `${Math.floor(seconds)}s`);
  return url.href;
}
