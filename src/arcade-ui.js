// The control panel shown while playing a machine. Each game kind gets its own body;
// `refresh()` is called whenever the game reports a change.
import { escapeHtml } from './util.js';

const $ = (sel, root) => root.querySelector(sel);

/** "You got Tape Pal sticker! ×2" (the count once you've more than one) */
function wonLine(r) {
  if (!r?.prize) return '';
  return `You got <b>${escapeHtml(r.prize.name)}</b>!${r.count > 1 ? ` <span class="pp-count">×${r.count}</span>` : ''}`;
}

const brokeLine = () => 'Not enough tokens.';

/** A play's price: a coin and the number (the "−10 tokens" toast spells it out when you pay). */
const price = (n) => `<span class="price"><span class="token-coin" aria-hidden="true"></span>${n}</span>`;
const key = (isTouch) => (isTouch ? '' : ' <kbd>Space</kbd>');

export function mountGamePanel(el, game, { isTouch }) {
  el.innerHTML = '';
  if (game.kind === 'gacha') return gachaPanel(el, game, isTouch);
  return droppingsPanel(el, game, isTouch);
}

function gachaPanel(el, game, isTouch) {
  el.innerHTML = `
    <button class="btn primary big pp-main" type="button" aria-label="Crank: ${game.price} tokens">Crank ${price(game.price)}${key(isTouch)}</button>
    <p class="pp-result" hidden></p>
    <p class="pp-meta"></p>`;
  const btn = $('.pp-main', el);
  btn.addEventListener('click', () => game.turn());
  const result = $('.pp-result', el);
  const meta = $('.pp-meta', el);
  return () => {
    btn.disabled = game.busy;
    if (game.broke) {
      result.hidden = false;
      result.innerHTML = brokeLine();
    } else if (game.result) {
      result.hidden = false;
      result.innerHTML = `<span class="pp-dot" style="background:${escapeHtml(game.result.color)}"></span>${wonLine(game.result) || (game.result.error ? escapeHtml(game.result.error) : `A <b>${escapeHtml(game.result.colorName)}</b> capsule!`)}`;
    } else result.hidden = true;
    meta.textContent = `${game.capsulesLeft} left${game.restocked ? ' · restocked!' : ''}`;
  };
}

function droppingsPanel(el, game, isTouch) {
  el.innerHTML = `
    <label class="pp-aim"><input type="range" min="-100" max="100" step="1" aria-label="Drop spot" /></label>
    <button class="btn primary big pp-main" type="button" aria-label="Drop: ${game.price} tokens">Drop ${price(game.price)}${key(isTouch)}</button>
    <p class="pp-msg"></p>
    <p class="pp-meta"></p>`;
  const btn = $('.pp-main', el);
  btn.addEventListener('click', () => game.letGo());
  const slider = $('input', el);
  slider.addEventListener('input', () => game.setAim((slider.value / 100) * game.aimRange));
  const msg = $('.pp-msg', el);
  const meta = $('.pp-meta', el);
  return () => {
    btn.disabled = game.busy;
    if (document.activeElement !== slider) slider.value = Math.round((game.aim / game.aimRange) * 100);
    slider.disabled = game.busy;
    // (a win replaces the instructions rather than adding to them)
    const won = game.result && wonLine(game.result);
    msg.innerHTML = game.broke ? brokeLine() : won ? `${game.result.jackpot ? '★ Jackpot! ' : ''}${won}` : escapeHtml(game.message);
    msg.classList.toggle('hot', Boolean(game.result) && !game.broke);
    meta.textContent = `Drops ${game.stats.drops} · Jackpots ${game.stats.jackpots}`;
  };
}
