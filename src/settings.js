// User settings, synced across the user's Chrome installs.

/** @typedef {{enabled: boolean, browseIndex: number, watchIndex: number}} Settings */
export const DEFAULTS = Object.freeze({ enabled: true, browseIndex: 0, watchIndex: 1 });

/** @returns {Promise<Settings>} */
export async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.sync.get(Object.keys(DEFAULTS))) };
}

/** @param {Partial<Settings>} patch */
export async function setSettings(patch) {
  await chrome.storage.sync.set(patch);
}
