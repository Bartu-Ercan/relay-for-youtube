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
