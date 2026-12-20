// User settings, synced across the user's Chrome installs.

/**
 * @typedef {{enabled: boolean, browseIndex: number, watchIndex: number, mirrorHistory: boolean, theme: 'auto'|'light'|'dark'}} Settings
 * content/bridge.js repeats the first four defaults; keep them in step.
 */
export const DEFAULTS = Object.freeze({ enabled: true, browseIndex: 0, watchIndex: 1, mirrorHistory: true, theme: 'auto' });

/** @returns {Promise<Settings>} */
export async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.sync.get(Object.keys(DEFAULTS))) };
}

/** @param {Partial<Settings>} patch */
export async function setSettings(patch) {
  await chrome.storage.sync.set(patch);
}
