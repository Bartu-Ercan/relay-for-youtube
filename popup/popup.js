import { fetchAccounts } from '../src/accounts.js';
import { getSettings, setSettings } from '../src/settings.js';
import { authuserOf, isWatchUrl } from '../src/rules.js';

const t = (key, sub) => chrome.i18n.getMessage(key, sub) || key;
const $ = (selector) => document.querySelector(selector);
const MANUAL_SLOTS = [0, 1, 2, 3, 4];
const OTHER = { browse: 'watch', watch: 'browse' };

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

function render() {
  const { enabled } = state.settings;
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
$('#toggle').addEventListener('click', toggle);
state.settings = await getSettings();
render();
state.accounts = await fetchAccounts();
render();
if (state.settings.enabled) playPass();
