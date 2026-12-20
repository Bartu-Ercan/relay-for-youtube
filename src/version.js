// "Is there a newer Relay?" Relay isn't on the Chrome Web Store, so nothing updates it for you;
// the popup asks GitHub at most twice a day and shows a download link when a newer release exists.

export const RELEASES_API = 'https://api.github.com/repos/Bartu-Ercan/relay-for-youtube/releases/latest';
const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;

const parts = (version) => {
  const match = String(version).trim().match(/^v?(\d+(?:\.\d+)*)$/);
  return match ? match[1].split('.').map(Number) : null;
};

/** True when `candidate` is a later version than `current` (e.g. "v1.10.0" > "1.9.3"). */
export function isNewer(candidate, current) {
  const a = parts(candidate);
  const b = parts(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return diff > 0;
  }
  return false;
}

/** @returns {{version: string, url: string} | null} from GitHub's latest-release JSON */
export function parseRelease(json) {
  if (!json || typeof json.tag_name !== 'string' || !parts(json.tag_name)) return null;
  if (typeof json.html_url !== 'string' || !json.html_url.startsWith('https://github.com/')) return null;
  return { version: json.tag_name.replace(/^v/, ''), url: json.html_url };
}

/** @returns {Promise<{version: string, url: string} | null>} a newer release, if there is one */
export async function newerRelease(currentVersion) {
  let { updateCheck } = await chrome.storage.local.get('updateCheck');
  if (!updateCheck || Date.now() - updateCheck.checkedAt > CHECK_EVERY_MS) {
    let latest = updateCheck?.latest ?? null;
    try {
      const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      if (res.ok) latest = parseRelease(await res.json());
    } catch {
      // offline or rate-limited: keep what we knew and try again later
    }
    updateCheck = { checkedAt: Date.now(), latest };
    await chrome.storage.local.set({ updateCheck });
  }
  const { latest } = updateCheck;
  return latest && isNewer(latest.version, currentVersion) ? latest : null;
}
