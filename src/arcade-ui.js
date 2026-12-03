// The control panel shown while playing a machine. Each game kind gets its own body, over
// the same counts (`status()`, from main.js: your tokens, the machine's set collected, and
// everyone's plays at it today); `refresh()` is called whenever the
// game, or your tokens, change.
import { escapeHtml } from './util.js';

const $ = (sel, root) => root.querySelector(sel);

/** "You got Tape Pal sticker!" */
function wonLine(r) {
  if (!r?.prize) return '';
  return `You got <b>${escapeHtml(r.prize.name)}</b>!`;
}

const brokeLine = () => 'Not enough tokens.';
const EMPTY = 'Nothing in this machine yet.';

/** A play's price: a coin and the number (the "−10 tokens" toast spells it out when you pay). */
const price = (n) => `<span class="price"><span class="token-coin" aria-hidden="true"></span>${n}</span>`;
const key = (isTouch) => (isTouch ? '' : ' <kbd>Space</kbd>');

export function mountGamePanel(el, game, { isTouch, status = () => ({}) }) {
  el.innerHTML = '';
  const body = game.kind === 'gacha' ? gachaPanel(el, game, isTouch) : droppingsPanel(el, game, isTouch);
  const counts = statsRow(el, game, status);
  // (on a phone the panel's over the bottom of the machine: style.css slides it away while a
  // play's on, `busy`)
  const root = el.closest('#play');
  return () => {
    body();
    counts();
    root?.classList.toggle('busy', game.busy);
  };
}

/** The counts under the button, each with its label: what each number is never left to guess. */
function statsRow(el, game, status) {
  const verb = game.kind === 'gacha' ? 'Cranks' : 'Drops';
  el.insertAdjacentHTML(
    'beforeend',
    `<dl class="pp-stats">
      <div><dt>Tokens</dt><dd class="pp-tokens"><span class="token-coin" aria-hidden="true"></span><span></span></dd></div>
      <div class="pp-set"><dt>Collected</dt><dd></dd></div>
      <div class="pp-today" hidden><dt>Total ${verb.toLowerCase()} today</dt><dd></dd></div>
    </dl>`,
  );
  const tokens = $('.pp-tokens span:last-child', el);
  const set = $('.pp-set', el);
  const today = $('.pp-today', el);
  return () => {
    const s = status();
    tokens.textContent = (s.tokens ?? 0).toLocaleString();
    set.hidden = !s.set;
    if (s.set) $('dd', set).innerHTML = `${s.set.have}<small> / ${s.set.of}</small>`;
    today.hidden = s.today == null;
    if (s.today != null) $('dd', today).textContent = s.today.toLocaleString();
  };
}

function gachaPanel(el, game, isTouch) {
  el.innerHTML = `
    <button class="btn primary big pp-main" type="button" aria-label="Crank: ${game.price} tokens">Crank ${price(game.price)}${key(isTouch)}</button>
    <p class="pp-result" aria-live="polite"></p>`;
  const btn = $('.pp-main', el);
  btn.addEventListener('click', () => game.turn());
  const result = $('.pp-result', el);
  return () => {
    const empty = game.hooks.empty(game);
    btn.disabled = game.busy || empty;
    // (a win's shown on the capsule itself, GOT IT! and its name: here only for screen readers)
    const r = game.result;
    result.classList.toggle('sr-only', Boolean(r?.prize) && !game.broke);
    result.innerHTML = empty ? EMPTY : game.broke ? brokeLine() : r?.prize ? wonLine(r) : r?.error ? escapeHtml(r.error) : '';
  };
}

function droppingsPanel(el, game, isTouch) {
  el.innerHTML = `
    <label class="pp-aim"><input type="range" min="-100" max="100" step="1" aria-label="Drop spot" /></label>
    <button class="btn primary big pp-main" type="button" aria-label="Drop: ${game.price} tokens">Drop ${price(game.price)}${key(isTouch)}</button>
    <p class="pp-msg"></p>`;
  const btn = $('.pp-main', el);
  btn.addEventListener('click', () => game.letGo());
  const slider = $('input', el);
  slider.addEventListener('input', () => game.setAim((slider.value / 100) * game.aimRange));
  const msg = $('.pp-msg', el);
  return () => {
    const empty = game.hooks.empty(game);
    btn.disabled = game.busy || empty;
    if (document.activeElement !== slider) slider.value = Math.round((game.aim / game.aimRange) * 100);
    slider.disabled = game.busy || empty;
    // (a win replaces the instructions rather than adding to them)
    const won = game.result && wonLine(game.result);
    msg.innerHTML = empty ? EMPTY : game.broke ? brokeLine() : won ? `${game.result.jackpot ? '★ Jackpot! ' : ''}${won}` : escapeHtml(game.message);
    msg.classList.toggle('hot', Boolean(game.result) && !game.broke);
  };
}
