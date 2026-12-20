// Reads the Google accounts signed in to this browser, in session order (the `authuser` index).

const LIST_ACCOUNTS_URL = 'https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard';

/**
 * @typedef {{index: number, name: string, email: string, photo: string}} Account
 * @param {string} text raw ListAccounts response
 * @returns {Account[]}
 */
export function parseListAccounts(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const entries = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
  return entries
    .filter((e) => Array.isArray(e) && typeof e[3] === 'string' && e[3].includes('@'))
    .map((e, order) => ({
      index: Number.isInteger(e[7]) ? e[7] : order,
      name: typeof e[2] === 'string' ? e[2] : '',
      email: e[3],
      photo: typeof e[4] === 'string' ? e[4] : '',
    }));
}

/** @returns {Promise<Account[]>} never rejects; an empty list means "pick by number". */
export async function fetchAccounts() {
  for (const method of ['GET', 'POST']) {
    try {
      const res = await fetch(LIST_ACCOUNTS_URL, { method, credentials: 'include', cache: 'no-store' });
      if (!res.ok) continue;
      const accounts = parseListAccounts(await res.text());
      if (accounts.length) return accounts;
    } catch {
      // network or CORS failure: try the next method, then fall back to manual picking
    }
  }
  return [];
}
