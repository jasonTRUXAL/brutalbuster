// The control panel shown while playing a machine. Each game kind gets its own body;
// `refresh()` is called whenever the game reports a change.
import { escapeHtml } from './util.js';

const $ = (sel, root) => root.querySelector(sel);

/** "You got the Tape Pal sticker! (your 2nd)" */
function wonLine(r) {
  if (!r?.prize) return '';
  const nth = r.count > 1 ? ` <span class="pp-soon">You've got ${r.count} of these now.</span>` : ' <span class="pp-soon">New in your collection (the token count opens it).</span>';
  return `You got: <b>${escapeHtml(r.prize.name)}</b>!${nth}`;
}

const brokeLine = (game) => `Not enough tokens: a play is <b>${game.price}</b>. Come back tomorrow, or watch a tape in the lounge.`;

export function mountGamePanel(el, game, { isTouch }) {
  el.innerHTML = '';
  if (game.kind === 'gacha') return gachaPanel(el, game, isTouch);
  return droppingsPanel(el, game, isTouch);
}

function gachaPanel(el, game, isTouch) {
  el.innerHTML = `
    <button class="btn primary big pp-main" type="button">Turn the crank · ${game.price} tokens ${isTouch ? '' : '<kbd>Space</kbd>'}</button>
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
      result.innerHTML = brokeLine(game);
    } else if (game.result) {
      result.hidden = false;
      result.innerHTML = `<span class="pp-dot" style="background:${escapeHtml(game.result.color)}"></span>${wonLine(game.result) || `A <b>${escapeHtml(game.result.colorName)}</b> capsule!`}`;
    } else result.hidden = true;
    meta.textContent = `${game.capsulesLeft} capsules left in the machine${game.restocked ? ' · just restocked!' : ''}`;
  };
}

function droppingsPanel(el, game, isTouch) {
  const hint = isTouch ? 'Slide to pick your spot, then drop.' : 'Aim with the mouse or <kbd>←</kbd><kbd>→</kbd>, then drop.';
  el.innerHTML = `
    <p class="pp-hint">${hint}</p>
    <label class="pp-aim"><span class="pp-label">Drop spot</span>
      <input type="range" min="-100" max="100" step="1" aria-label="Drop spot" /></label>
    <button class="btn primary big pp-main" type="button">Drop · ${game.price} tokens ${isTouch ? '' : '<kbd>Space</kbd>'}</button>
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
    msg.innerHTML = game.broke ? brokeLine(game) : game.result ? `${escapeHtml(game.message)} ${wonLine(game.result)}` : escapeHtml(game.message);
    msg.classList.toggle('hot', Boolean(game.result) && !game.broke);
    meta.textContent = `New nails every day · drops ${game.stats.drops} · jackpots ${game.stats.jackpots}`;
  };
}
