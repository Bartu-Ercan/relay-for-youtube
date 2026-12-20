import { fetchAccounts } from '../src/accounts.js';
import { getSettings, setSettings } from '../src/settings.js';
import { authuserOf, isWatchUrl } from '../src/rules.js';
import { newerRelease } from '../src/version.js';

const t = (key, sub) => chrome.i18n.getMessage(key, sub) || key;
const $ = (selector) => document.querySelector(selector);
const MANUAL_SLOTS = [0, 1, 2, 3, 4];
const OTHER = { browse: 'watch', watch: 'browse' };
const THEMES = ['auto', 'light', 'dark'];
const THEME_ICONS = {
  auto: '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 2.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor"/></svg>',
  light: '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="3.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 1.75v1.5M9 14.75v1.5M1.75 9h1.5M14.75 9h1.5M3.87 3.87l1.06 1.06M13.07 13.07l1.06 1.06M3.87 14.13l1.06-1.06M13.07 4.93l1.06-1.06" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  dark: '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M14.9 11.2A6.25 6.25 0 0 1 6.8 3.1a6.25 6.25 0 1 0 8.1 8.1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
};

const state = { settings: null, accounts: [], open: null, saved: false };

const CHEVRON = '<svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TICK = '<svg class="tick" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.5l2.5 2.5L11 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function localize() {
  document.documentElement.lang = chrome.i18n.getUILanguage();
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
}

/** The account shown for a session index; a numbered placeholder when accounts couldn't be read. */
function accountFor(index) {
  const found = state.accounts.find((a) => a.index === index);
  if (found) return found;
  const ordinal = String(index + 1);
  return { index, name: t('accountAt', ordinal), email: t('accountAtHint', ordinal), photo: '' };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function avatar(account) {
  const box = el('span', 'avatar');
  const initial = (account.name || account.email || '?').trim().charAt(0).toUpperCase();
  box.textContent = state.accounts.length ? initial : String(account.index + 1);
  if (account.photo) {
    const img = el('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = account.photo;
    img.addEventListener('load', () => box.replaceChildren(img));
  }
  return box;
}

function who(account, roleText) {
  const box = el('span', 'who');
  if (roleText) box.append(el('span', 'role', roleText));
  box.append(el('span', 'name', account.name || account.email));
  if (account.email && account.name) box.append(el('span', 'email', account.email));
  return box;
}

function renderSeat(seat) {
  const host = $(`.seat[data-seat="${seat}"]`);
  const current = state.settings[`${seat}Index`];
  const pickerId = `picker-${seat}`;

  const button = el('button', 'seat-btn');
  button.type = 'button';
  button.setAttribute('aria-expanded', String(state.open === seat));
  button.setAttribute('aria-controls', pickerId);
  button.title = t('changeAccount');
  button.append(avatar(accountFor(current)), who(accountFor(current), t(`${seat}Role`)));
  button.insertAdjacentHTML('beforeend', CHEVRON);
  button.addEventListener('click', () => {
    state.open = state.open === seat ? null : seat;
    render();
    if (state.open) $(`#${pickerId} [aria-selected="true"]`)?.focus();
  });
  host.replaceChildren(button);

  if (state.open !== seat) return;
  const list = el('ul', 'picker');
  list.id = pickerId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', t(`${seat}Role`));
  const options = state.accounts.length ? state.accounts : MANUAL_SLOTS.map(accountFor);
  for (const account of options) {
    const option = el('button');
    option.type = 'button';
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(account.index === current));
    option.append(avatar(account), who(account));
    option.insertAdjacentHTML('beforeend', TICK);
    option.addEventListener('click', () => pick(seat, account.index));
    const item = el('li');
    item.append(option);
    list.append(item);
  }
  host.append(list);
}

/** Choosing the other seat's account swaps the two, so they never end up the same by accident. */
async function pick(seat, index) {
  const { settings } = state;
  const patch = { [`${seat}Index`]: index };
  const other = OTHER[seat];
  if (settings[`${other}Index`] === index) patch[`${other}Index`] = settings[`${seat}Index`];
  state.settings = { ...settings, ...patch };
  state.open = null;
  state.saved = true;
  render();
  $(`.seat[data-seat="${seat}"] .seat-btn`).focus();
  await setSettings(patch);
}

async function toggle() {
  const enabled = !state.settings.enabled;
  state.settings = { ...state.settings, enabled };
  render();
  if (enabled) playPass();
  await setSettings({ enabled });
}

function positionTrack() {
  const relay = $('#relay').getBoundingClientRect();
  const [top, bottom] = [...document.querySelectorAll('.seat > .seat-btn .avatar')].map((a) => {
    const r = a.getBoundingClientRect();
    return r.top + r.height / 2 - relay.top;
  });
  const track = $('.track');
  track.style.top = `${top}px`;
  track.style.height = `${bottom - top}px`;
}

function playPass() {
  const relay = $('#relay');
  relay.classList.remove('pass');
  void relay.offsetWidth; // restart the animation
  relay.classList.add('pass');
}

function renderNote() {
  const note = $('#note');
  const { enabled, browseIndex, watchIndex } = state.settings;
  let text = '';
  let warn = false;
  if (enabled && browseIndex === watchIndex) [text, warn] = [t('sameAccount'), true];
  else if (state.open && !state.accounts.length) text = t('accountsUnavailable');
  else if (state.saved) text = t('appliesToNew');
  note.textContent = text;
  note.classList.toggle('warn', warn);
  note.hidden = !text;
}

async function renderStatus() {
  const status = $('#status');
  const { enabled, watchIndex } = state.settings;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? '';
  const onYoutube = /^https:\/\/(www\.|m\.)?youtube\.com\//.test(url);
  let key = 'statusOther';
  let mood = 'idle';
  if (!enabled) key = 'statusOff';
  else if (onYoutube && authuserOf(url) === watchIndex) [key, mood] = ['statusWatch', 'watch'];
  else if (onYoutube) [key, mood] = [isWatchUrl(url) ? 'statusBrowse' : 'statusYoutube', 'browse'];
  status.dataset.state = mood;
  $('#statusText').textContent = t(key);
}

function renderTheme() {
  const { theme } = state.settings;
  const root = document.documentElement;
  if (theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = theme;
  localStorage.setItem('relay-theme', theme);
  const button = $('#theme');
  button.innerHTML = THEME_ICONS[theme];
  const label = t(`theme_${theme}`);
  button.setAttribute('aria-label', label);
  button.title = label;
}

async function cycleTheme() {
  const theme = THEMES[(THEMES.indexOf(state.settings.theme) + 1) % THEMES.length];
  state.settings = { ...state.settings, theme };
  renderTheme();
  await setSettings({ theme });
}

async function toggleMirror() {
  const mirrorHistory = !state.settings.mirrorHistory;
  state.settings = { ...state.settings, mirrorHistory };
  render();
  await setSettings({ mirrorHistory });
}

const LAST_KEYS = { watch: 'lastWatch', like: 'lastLike', removelike: 'lastUnlike', dislike: 'lastDislike' };

function ago(at) {
  const minutes = Math.round((Date.now() - at) / 60000);
  const format = new Intl.RelativeTimeFormat(chrome.i18n.getUILanguage(), { numeric: 'auto' });
  if (minutes < 1) return format.format(0, 'second');
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 48 * 60) return format.format(-Math.round(minutes / 60), 'hour');
  return format.format(-Math.round(minutes / 1440), 'day');
}

/** "Added: <title>, 3 minutes ago", so a silent break on YouTube's side shows up here. */
function renderLastMirror(last) {
  const line = $('#lastMirror');
  line.hidden = !last;
  if (!last) return;
  line.classList.toggle('failed', !last.ok);
  const what = el('span', 'what', last.ok ? t(LAST_KEYS[last.kind], last.title || last.videoId) : t('lastFailed'));
  what.title = what.textContent;
  line.replaceChildren(what, el('span', 'when', ago(last.at)));
}

async function renderUpdate() {
  const release = await newerRelease(chrome.runtime.getManifest().version);
  const link = $('#update');
  link.hidden = !release;
  if (!release) return;
  link.href = release.url;
  link.textContent = t('updateAvailable', release.version);
}

function render() {
  const { enabled } = state.settings;
  $('#mirror').setAttribute('aria-checked', String(state.settings.mirrorHistory));
  renderTheme();
  document.body.classList.toggle('off', !enabled);
  $('#toggle').setAttribute('aria-checked', String(enabled));
  renderSeat('browse');
  renderSeat('watch');
  renderNote();
  renderStatus();
  positionTrack();
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !state.open) return;
  const seat = state.open;
  state.open = null;
  render();
  $(`.seat[data-seat="${seat}"] .seat-btn`).focus();
  event.preventDefault();
});

localize();
chrome.storage.local.get('lastMirror').then(({ lastMirror }) => renderLastMirror(lastMirror));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.lastMirror) renderLastMirror(changes.lastMirror.newValue);
});
renderUpdate();
$('#toggle').addEventListener('click', toggle);
$('#theme').addEventListener('click', cycleTheme);
$('#mirror').addEventListener('click', toggleMirror);
state.settings = await getSettings();
render();
state.accounts = await fetchAccounts();
render();
if (state.settings.enabled) playPass();
