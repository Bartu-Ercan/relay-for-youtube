import { buildRules, accountsRule, withAuthuser, RULE_IDS, ACCOUNTS_RULE_ID, authuserOf } from './rules.js';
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

// Right-click menu: open a video on a chosen account, or move the current one to the other account.
const VIDEO_PAGES = [
  'https://www.youtube.com/watch*', 'https://youtube.com/watch*', 'https://m.youtube.com/watch*',
  'https://www.youtube.com/shorts/*', 'https://youtube.com/shorts/*', 'https://m.youtube.com/shorts/*',
];
const VIDEO_LINKS = [...VIDEO_PAGES, 'https://youtu.be/*'];
const MENU = { watch: 'open-watch', browse: 'open-browse', continue: 'continue-other' };

async function syncMenus(settings) {
  await chrome.contextMenus.removeAll();
  if (!settings.enabled || settings.browseIndex === settings.watchIndex) return;
  const t = (key) => chrome.i18n.getMessage(key);
  chrome.contextMenus.create({ id: MENU.watch, title: t('menuOpenWatch'), contexts: ['link'], targetUrlPatterns: VIDEO_LINKS });
  chrome.contextMenus.create({ id: MENU.browse, title: t('menuOpenBrowse'), contexts: ['link'], targetUrlPatterns: VIDEO_LINKS });
  chrome.contextMenus.create({ id: MENU.continue, title: t('menuContinueOther'), contexts: ['page', 'video'], documentUrlPatterns: VIDEO_PAGES });
}

/** Pauses the tab's video and returns where it was, so the other account can pick up from there. */
async function takeOverPlayback(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const video = document.querySelector('video');
        if (!video) return undefined;
        video.pause();
        return video.currentTime;
      },
    });
    return typeof result === 'number' && result > 1 ? result : undefined;
  } catch {
    return undefined;
  }
}

async function handleMenuClick(info, tab) {
  const settings = await getSettings();
  let target = null;
  if (info.menuItemId === MENU.watch) target = withAuthuser(info.linkUrl, settings.watchIndex);
  if (info.menuItemId === MENU.browse) target = withAuthuser(info.linkUrl, settings.browseIndex);
  if (info.menuItemId === MENU.continue) {
    const onWatch = authuserOf(info.pageUrl) === settings.watchIndex;
    target = withAuthuser(info.pageUrl, onWatch ? settings.browseIndex : settings.watchIndex, await takeOverPlayback(tab.id));
  }
  if (!target) return;
  return chrome.tabs.create({ url: target, index: tab.index + 1, openerTabId: tab.id, active: info.menuItemId === MENU.continue });
}

chrome.contextMenus.onClicked.addListener(handleMenuClick);
self.relay = { handleMenuClick }; // lets scripts/e2e.mjs drive the menu, which automation can't right-click

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.action.setBadgeBackgroundColor({ color: LIVE_COLOR });
  const settings = await syncRules();
  repaintAll(settings);
  syncMenus(settings);
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.action.setBadgeBackgroundColor({ color: LIVE_COLOR });
  await syncRules();
});

chrome.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== 'sync') return;
  const settings = await syncRules();
  repaintAll(settings);
  syncMenus(settings);
});

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.url || info.status === 'complete') paintBadge(tabId, tab.url, await getSettings());
});
