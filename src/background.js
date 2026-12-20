import { buildRules, accountsRule, RULE_IDS, ACCOUNTS_RULE_ID, authuserOf } from './rules.js';
import { getSettings } from './settings.js';

const YOUTUBE_TABS = ['https://www.youtube.com/*', 'https://youtube.com/*', 'https://m.youtube.com/*'];
const LIVE_COLOR = '#F29D0B';

async function syncRules() {
  const settings = await getSettings();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [...RULE_IDS, ACCOUNTS_RULE_ID],
    addRules: [...buildRules(settings), accountsRule(chrome.runtime.id)],
  });
  return settings;
}

/** A small amber dot on the toolbar icon marks tabs that play on the watch account. */
function paintBadge(tabId, url, settings) {
  const active = settings.enabled && settings.browseIndex !== settings.watchIndex;
  const live = active && /^https:\/\/(www\.|m\.)?youtube\.com\//.test(url ?? '') && authuserOf(url) === settings.watchIndex;
  chrome.action.setBadgeText({ tabId, text: live ? ' ' : '' }).catch(() => {});
}

async function repaintAll(settings) {
  const tabs = await chrome.tabs.query({ url: YOUTUBE_TABS });
  for (const tab of tabs) paintBadge(tab.id, tab.url, settings);
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.action.setBadgeBackgroundColor({ color: LIVE_COLOR });
  repaintAll(await syncRules());
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.action.setBadgeBackgroundColor({ color: LIVE_COLOR });
  await syncRules();
});

chrome.storage.onChanged.addListener(async (_changes, area) => {
  if (area === 'sync') repaintAll(await syncRules());
});

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.url || info.status === 'complete') paintBadge(tabId, tab.url, await getSettings());
});
