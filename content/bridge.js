// Runs in the extension's isolated world on YouTube and hands Relay's settings to
// content/mirror-main.js, which runs in the page and can't read extension storage.
(() => {
  const DEFAULTS = { enabled: true, browseIndex: 0, watchIndex: 1, mirrorHistory: true }; // same as src/settings.js

  async function send() {
    const settings = { ...DEFAULTS, ...(await chrome.storage.sync.get(Object.keys(DEFAULTS))) };
    document.dispatchEvent(new CustomEvent('relay:settings', { detail: JSON.stringify(settings) }));
  }

  document.addEventListener('relay:hello', send);
  chrome.storage.onChanged.addListener((_changes, area) => { if (area === 'sync') send(); });
  send();
})();
