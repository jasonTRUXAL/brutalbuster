// Admin mode: tools for making the store's own content (docs/custom.md). On with ?admin
// in the address, or Ctrl+Shift+A, which opens this panel (remembered in this browser;
// ?admin=0 or the panel's "Turn admin mode off" turn it off). Nothing here changes the live store: it makes files and settings to
// upload (public/custom/), and "Try it" previews only in this browser.
//   - Moose Droppings board editor: place nails, check the board the way the daily ones
//     are checked, drop test balls, try it at the stall, copy it for custom.json.
//   - Prizes: preview a picture or model as a prize, see what each machine has today, and
//     make a set (its pieces, its premiums, when it's in) to copy into custom.json.
//   - Store (an admin signed in where the API's running, i.e. staging): upload files, and
//     change the store's live list (art, prizes, sets, boards, radio; worker/content.js),
//     then Publish it to brutalbuster.com. The other tabs' "Add to the store" save there too.
//   - Templates: the filler art at the right sizes, to paint over.
//   - Testing: set this browser's own state for trying things by hand (the front door,
//     tokens, prizes, the rental's due time, the visit streak, the sky). It changes only
//     what's kept in this browser, through the `testing` hooks main.js hands the panel.
import { BOARD, MIN_GAP, cleanPins, createWorld, dateOf, dayNumber, drop, generateBoard, makeCustomBoard, step, PATTERNS } from './droppings-physics.js';
import { fillerArt, ART_SIZES } from './prizes.js';
import { MACHINES, customSets, prizeContent } from './rewards.js';
import { loadLive, saveLive, publishLive, uploadFile, listFiles } from './content-api.js';
import { prizeRender } from './prize-models.js';
import { escapeHtml } from './util.js';

const MACHINE_NAMES = { 'gacha-1': 'Capsule machine 1', 'gacha-2': 'Capsule machine 2', 'gacha-3': 'Capsule machine 3', 'gacha-4': 'Capsule machine 4', droppings: 'Moose Droppings' };

const KEY = 'bb.admin';
const TRY = 'bb.tryBoard';
const TAB = 'bb.adminTab'; // (the panel opens on the tab you last had)
/** Read (no `v`), set, or (null) clear a remembered setting. */
const store = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // (storage blocked: it lasts this visit)
  }
  return null;
};

/** Is admin mode on? (?admin turns it on, ?admin=0 off; either is remembered.) */
export function adminEnabled(params) {
  if (params.has('admin')) store(KEY, params.get('admin') === '0' ? null : '1');
  return store(KEY) === '1';
}

export function setAdminEnabled(on) {
  store(KEY, on ? '1' : null);
}

/** The board admin mode is trying out at the stall (this browser tab only), or null. */
export function tryBoard() {
  try {
    return JSON.parse(sessionStorage.getItem(TRY) || 'null');
  } catch {
    return null;
  }
}

/** A name as an id: "Mario Party!" → "mario-party". */
const slugOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const THEME_COLORS = { tape: '#e3262c', snack: '#1fa64a', game: '#f2c200', tv: '#2a63d8', rare: '#ffcf33' };
const K = 640; // pixels per metre in the editor
const M = 0.02; // margin round the play area (m)
const TOP = BOARD.dropY + 0.05;
const BOTTOM = BOARD.slots.y0 - 0.02;

export class AdminPanel {
  /**
   * `renderer`: for prize previews; `pools`: what each machine gives now (rewards.js
   * prizePools); `content`: every prize and set (rewards.js prizeContent).
   * `testing`: { status(), run(action, arg) } from main.js, for the Testing tab.
   */
  constructor({ onClose, onOff, renderer, pools, content, testing, live = {} }) {
    this.onClose = onClose;
    this.onOff = onOff;
    this.renderer = renderer;
    this.pools = pools;
    this.content = content;
    this.testing = testing;
    this.editable = Boolean(live.edit); // (the store's live list can be changed here: the Store tab)
    this.canPublish = Boolean(live.publish);
    this.live = null; // { custom, version } once loaded
    this.el = document.createElement('section');
    this.el.id = 'admin';
    this.el.className = 'overlay';
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="admin-card">
        <header>
          <h2>Admin</h2>
          <nav class="admin-tabs">
            <button type="button" data-tab="board" aria-pressed="true">Moose Droppings board</button>
            <button type="button" data-tab="prizes" aria-pressed="false">Prizes</button>
            <button type="button" data-tab="store" aria-pressed="false"${live.edit ? '' : ' hidden'}>Store</button>
            <button type="button" data-tab="templates" aria-pressed="false">Art templates</button>
            <button type="button" data-tab="testing" aria-pressed="false">Testing</button>
          </nav>
          <button class="btn ghost" data-act="off" type="button">Turn admin mode off</button>
          <button class="btn ghost" data-act="close" type="button">Close <kbd>Q</kbd></button>
        </header>
        <div class="admin-body" data-page="board">
          <canvas class="ab-canvas"></canvas>
          <div class="ab-side">
            <p class="ab-help">Click to put a nail in or take one out. Click along the top to drop a test ball from there.</p>
            <label>Start from <select class="ab-from"></select></label>
            <div class="ab-row">
              <button class="btn" data-act="mirror" type="button">Mirror left → right</button>
              <button class="btn" data-act="clear" type="button">Clear</button>
            </div>
            <div class="ab-row"><button class="btn primary" data-act="check" type="button">Check the board</button></div>
            <div class="ab-result"></div>
            <label>Name <input class="ab-name" maxlength="24" value="Special"></label>
            <label>Date (UTC) <input class="ab-date" type="date"></label>
            <div class="ab-row">
              <button class="btn" data-act="try" type="button" disabled>Try it at the stall</button>
              <button class="btn" data-act="copy" type="button" disabled${live.edit ? ' hidden' : ''}>Copy for custom.json</button>
              <button class="btn primary" data-act="board-add" type="button" disabled${live.edit ? '' : ' hidden'}>Add to the store</button>
            </div>
            <p class="ab-trying" hidden>You're trying a board at the stall (this tab only). <button class="btn ghost" data-act="untry" type="button">Stop</button></p>
            <textarea class="ab-out" readonly hidden></textarea>
          </div>
        </div>
        <div class="admin-body" data-page="prizes" hidden>
          <div class="ap-preview"><img alt="" hidden><p>Pick a picture or a model to see it as a prize.</p></div>
          <div class="ab-side">
            <label>Picture (PNG with a see-through background) or model (GLB) <input class="ap-file" type="file" accept=".png,.jpg,.jpeg,.webp,.glb"></label>
            <label>It's a <select class="ap-type"><option value="sticker">sticker</option><option value="pin">pin</option><option value="figurine">figurine (GLB)</option></select></label>
            <label>Name <input class="ap-name" maxlength="60" placeholder="Moose sticker"></label>
            <p class="ap-where"></p>
            <div class="ab-row"><button class="btn" data-act="prize-copy" type="button" disabled${live.edit ? ' hidden' : ''}>Copy for custom.json</button><button class="btn primary" data-act="prize-add" type="button" disabled${live.edit ? '' : ' hidden'}>Add to the store</button></div>
            <textarea class="ap-out ab-out" readonly hidden></textarea>
            <h3>What the machines have today</h3>
            <div class="ap-pools"></div>
            <h3>Make a set</h3>
            <p class="ap-help">A machine gives its sets' pieces; turning in one of each swaps them for a premium (so does the Moose Droppings jackpot). ${live.edit ? 'Add its prizes first (above).' : 'Name the prizes in custom.json first.'}</p>
            <label>Name <input class="as-name" maxlength="60" placeholder="Shenmue"></label>
            <label>Machine <select class="as-machine">${Object.keys(MACHINES).map((m) => `<option value="${m}">${MACHINE_NAMES[m]} (${MACHINES[m]}s)</option>`).join('')}</select></label>
            <fieldset class="as-pick"><legend>Pieces</legend><div class="as-pieces"></div></fieldset>
            <fieldset class="as-pick"><legend>Premiums (for turning it in)</legend><div class="as-premiums"></div></fieldset>
            <div class="ab-row"><label>In from <input class="as-from" type="date"></label><label>until <input class="as-until" type="date"></label></div>
            <p class="as-check"></p>
            <div class="ab-row"><button class="btn" data-act="set-copy" type="button" disabled${live.edit ? ' hidden' : ''}>Copy for custom.json</button><button class="btn primary" data-act="set-add" type="button" disabled${live.edit ? '' : ' hidden'}>Add to the store</button></div>
            <textarea class="as-out ab-out" readonly hidden></textarea>
          </div>
        </div>
        <div class="admin-body" data-page="store" hidden>
          <div class="tt-grid">
            <section><h3>This store</h3>
              <p class="tt-now st-now"></p>
              <p class="ab-help">Changes show here once the store's reloaded.${live.publish ? ' brutalbuster.com gets them when you publish.' : ''}</p>
              <div class="ab-row"><button class="btn" data-act="reload" type="button">Reload</button>${live.publish ? '<button class="btn primary" data-act="publish" type="button">Publish to brutalbuster.com</button>' : ''}</div>
            </section>
            <section><h3>Files</h3>
              <label>Upload <input class="st-upload" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.glb,.mp3"></label>
              <p class="ab-help">Pictures (PNG, JPG, WebP), models (GLB) and songs (MP3). Prizes are added from the Prizes tab.</p>
              <ul class="st-files"></ul>
            </section>
            <section><h3>Art</h3><div class="st-art"></div></section>
            <section><h3>Car radio</h3><ul class="st-radio"></ul>
              <div class="ab-row"><select class="st-song"></select><input class="st-artist" maxlength="60" placeholder="Artist"><input class="st-title" maxlength="80" placeholder="Title"><button class="btn" data-act="song-add" type="button">Add</button></div>
            </section>
            <section><h3>Prizes, sets and boards</h3><p class="tt-now st-problems"></p><ul class="st-items"></ul></section>
            <section><h3>Everything, as it's kept</h3>
              <textarea class="st-json ab-out" spellcheck="false"></textarea>
              <div class="ab-row"><button class="btn" data-act="json-save" type="button">Save</button></div>
            </section>
          </div>
        </div>
        <div class="admin-body" data-page="templates" hidden>
          <p>The store's filler art at the sizes custom.json expects (docs/custom.md). Paint over one, upload it to <b>public/custom/</b>, and name it in <b>custom.json</b>.</p>
          <div class="at-list"></div>
        </div>
        <div class="admin-body" data-page="testing" hidden>
          <p class="ab-help">For trying things by hand. Everything here changes only this browser's own card, prizes and door.</p>
          <div class="tt-grid">
            <section><h3>Front door</h3><p class="tt-now" data-now="door"></p>
              <div class="ab-row" data-group="door">
                <button class="btn" data-test="door" data-arg="" type="button">Locked</button>
                <button class="btn" data-test="door" data-arg="keys" type="button">Keys in pocket</button>
                <button class="btn" data-test="door" data-arg="open" type="button">Open</button>
              </div></section>
            <section><h3>Tokens</h3><p class="tt-now" data-now="tokens"></p>
              <div class="ab-row">
                <button class="btn" data-test="tokens" data-arg="10" type="button">+10</button>
                <button class="btn" data-test="tokens" data-arg="100" type="button">+100</button>
                <button class="btn" data-test="tokens" data-arg="1000" type="button">+1000</button>
                <button class="btn" data-test="tokens" data-arg="-10" type="button">−10</button>
                <button class="btn" data-test="zero" type="button">Zero</button>
              </div></section>
            <section><h3>Prizes</h3><p class="tt-now" data-now="prizes"></p>
              <div class="ab-row">
                <button class="btn" data-test="prizes" data-arg="1" type="button">+1 random</button>
                <button class="btn" data-test="prizes" data-arg="5" type="button">+5 random</button>
                <button class="btn" data-test="prizes" data-arg="20" type="button">+20 random</button>
                <button class="btn" data-test="allPrizes" type="button">One of each</button>
                <button class="btn" data-test="clearPrizes" type="button">Clear</button>
              </div></section>
            <section><h3>Rental</h3><p class="tt-now" data-now="rental"></p>
              <div class="ab-row">
                <button class="btn" data-test="rent" type="button">Rent a random tape</button>
                <button class="btn" data-test="due" data-arg="ontime" type="button">On time</button>
                <button class="btn" data-test="due" data-arg="soon" type="button">Overdue in 1 min</button>
                <button class="btn" data-test="due" data-arg="overdue" type="button">Overdue</button>
                <button class="btn" data-test="unrent" type="button">Clear</button>
              </div></section>
            <section><h3>Visits and streak</h3><p class="tt-now" data-now="visits"></p>
              <div class="ab-row">
                <button class="btn" data-test="nextDay" type="button">Come back tomorrow</button>
                <button class="btn" data-test="missDay" type="button">Miss a day</button>
                <button class="btn" data-test="streakDay" data-arg="7" type="button">Day 7</button>
                <button class="btn" data-test="streakDay" data-arg="30" type="button">Day 30</button>
                <button class="btn" data-test="resetToday" type="button">Reset today's caps</button>
                <button class="btn" data-test="resetCard" type="button">New card</button>
              </div></section>
            <section><h3>Sky</h3><p class="tt-now" data-now="phase"></p>
              <div class="ab-row" data-group="phase">
                <button class="btn" data-test="phase" data-arg="clock" type="button">Clock</button>
                <button class="btn" data-test="phase" data-arg="dawn" type="button">Dawn</button>
                <button class="btn" data-test="phase" data-arg="day" type="button">Day</button>
                <button class="btn" data-test="phase" data-arg="dusk" type="button">Dusk</button>
                <button class="btn" data-test="phase" data-arg="night" type="button">Night</button>
              </div></section>
            <section><h3>Season</h3><p class="tt-now" data-now="season"></p>
              <div class="ab-row" data-group="season">
                <button class="btn" data-test="season" data-arg="auto" type="button">Calendar</button>
                <button class="btn" data-test="season" data-arg="halloween" type="button">Halloween</button>
                <button class="btn" data-test="season" data-arg="winter" type="button">Winter</button>
                <button class="btn" data-test="season" data-arg="valentine" type="button">Valentine</button>
                <button class="btn" data-test="season" data-arg="none" type="button">None</button>
              </div></section>
          </div>
        </div>
      </div>`;
    document.body.appendChild(this.el);
    this.canvas = this.el.querySelector('.ab-canvas');
    this.canvas.width = Math.round((2 * BOARD.inner + 2 * M) * K);
    this.canvas.height = Math.round((TOP - BOTTOM) * K);
    this.ctx = this.canvas.getContext('2d');
    this.day = dayNumber();
    this.pins = [];
    this.checked = null;
    this.ball = null;
    this.flash = null;
    this._wire();
    this._load('today');
    this._tab(store(TAB) || 'board');
  }

  open() {
    this.el.hidden = false;
    this.el.querySelector('.ab-trying').hidden = !tryBoard();
    this._draw();
    this._status();
  }

  close() {
    this.el.hidden = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  get isOpen() {
    return !this.el.hidden;
  }

  // ------------------------------------------------------------ wiring

  _wire() {
    const $ = (s) => this.el.querySelector(s);
    const from = $('.ab-from');
    from.innerHTML = [`<option value="today">Today's board</option>`, ...PATTERNS.map((p) => `<option value="${p}">${p}</option>`), `<option value="empty">Nothing (empty)</option>`].join('');
    from.addEventListener('change', () => this._load(from.value));
    $('.ab-date').value = dateOf(this.day + 1);
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) return this.onClose?.();
      const act = e.target.closest('[data-act]')?.dataset.act;
      const tab = e.target.closest('[data-tab]')?.dataset.tab;
      if (tab) this._tab(tab);
      const test = e.target.closest('[data-test]');
      if (test) {
        // (it may wait on the server: then the status follows once it's done)
        Promise.resolve(this.testing?.run(test.dataset.test, test.dataset.arg)).then(() => this._status());
      }
      if (act === 'close') this.onClose?.();
      else if (act === 'off') this.onOff?.();
      else if (act === 'mirror') this._mirror();
      else if (act === 'clear') this._set([]);
      else if (act === 'check') this._check();
      else if (act === 'try') this._try();
      else if (act === 'untry') this._untry();
      else if (act === 'copy') this._copy();
      else if (act === 'prize-copy') this._prizeCopy();
      else if (act === 'set-copy') this._setCopy();
      else if (act === 'prize-add') this._prizeAdd();
      else if (act === 'set-add') this._setAdd();
      else if (act === 'board-add') this._boardAdd();
      else if (act === 'reload') location.reload();
      else if (act === 'publish') this._publish();
      else if (act === 'song-add') this._songAdd();
      else if (act === 'json-save') this._jsonSave();
      const remove = e.target.closest('[data-remove]');
      if (remove) this._remove(remove.dataset.remove, remove.dataset.id);
    });
    this.canvas.addEventListener('click', (e) => {
      const r = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * this.canvas.width / K - BOARD.inner - M;
      const y = TOP - ((e.clientY - r.top) / r.height) * this.canvas.height / K;
      if (y > BOARD.field.y1 + 0.02) return this._testDrop(x);
      this._toggle(x, y);
    });
  }

  _tab(name) {
    this.el.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === name)));
    this.el.querySelectorAll('.admin-body').forEach((p) => (p.hidden = p.dataset.page !== name));
    if (name === 'templates') this._templates();
    if (name === 'prizes') this._prizes();
    if (name === 'testing') this._status();
    if (name === 'store') this._store();
    store(TAB, name);
  }

  // ------------------------------------------------------------ testing

  /** What the Testing tab's settings are now (and which button of each set is on). */
  _status() {
    const s = this.testing?.status();
    if (!s) return;
    const when = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const now = {
      door: { '': 'Locked, keys by the lounge VCR', keys: 'Locked, keys in your pocket', open: 'Open' }[s.door] ?? s.door,
      tokens: `${s.tokens} tokens`,
      prizes: `${s.prizes.total} prizes, ${s.prizes.kinds} of ${s.prizes.all} kinds`,
      rental: s.rental ? `${escapeHtml(s.rental.title)}: due ${when(s.rental.due)}${s.rental.late ? ' <b class="bad">OVERDUE</b>' : ''}` : 'Nothing out',
      visits: `Day ${s.streak} in a row (best ${s.best}), ${s.visits} visits, last ${s.lastDay || 'never'}`,
      phase: s.phase === 'clock' ? `Following the clock (${s.sky} now)` : `Fixed at ${s.phase} until you reload`,
      season: `${s.season || 'none'}${s.seasonFixed ? '' : ' (from the calendar)'}. Changing it reloads the page.`,
    };
    for (const [k, v] of Object.entries(now)) this.el.querySelector(`[data-now="${k}"]`).innerHTML = v;
    const on = { door: s.door, phase: s.phase, season: s.seasonFixed ? s.season || 'none' : 'auto' };
    for (const [g, v] of Object.entries(on)) this.el.querySelectorAll(`[data-group="${g}"] [data-test]`).forEach((b) => b.classList.toggle('primary', b.dataset.arg === v));
    const rented = Boolean(s.rental);
    this.el.querySelectorAll('[data-test="due"], [data-test="unrent"]').forEach((b) => (b.disabled = !rented));
    this.el.querySelector('[data-test="rent"]').disabled = rented;
  }

  // ------------------------------------------------------------ the board

  _load(from) {
    if (from === 'empty') return this._set([]);
    let day = this.day;
    if (from !== 'today') while (PATTERNS[((day % PATTERNS.length) + PATTERNS.length) % PATTERNS.length] !== from) day++;
    // A day's first try at its nails doesn't always pass (the game then tries again), and
    // a board made here is checked with this day's first slots, so start from the first
    // try whose nails pass with those.
    for (let attempt = 0; attempt < 10; attempt++) {
      const pins = generateBoard(day, attempt).pins;
      if (makeCustomBoard(this.day, { pins }).check.ok) return this._set(pins);
    }
    this._set(generateBoard(day, 0).pins);
  }

  _set(pins) {
    this.pins = cleanPins(pins);
    this.checked = null;
    this.ball = null;
    this.el.querySelector('.ab-result').textContent = `${this.pins.length} nails. Check it before you use it.`;
    this.el.querySelector('[data-act="try"]').disabled = true;
    this.el.querySelector('[data-act="copy"]').disabled = true;
    this._draw();
  }

  _toggle(x, y) {
    const i = this.pins.findIndex(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < (MIN_GAP * 0.6) ** 2);
    if (i >= 0) return this._set(this.pins.filter((_, k) => k !== i));
    const next = cleanPins([...this.pins, [x, y]]);
    if (next.length === this.pins.length) {
      // too close to another nail (or off the field): say so
      this.flash = { x, y, until: performance.now() + 400 };
      this._animate();
      return;
    }
    this._set(next);
  }

  _mirror() {
    const left = this.pins.filter(([x]) => x < -MIN_GAP / 2);
    this._set([...left, ...left.map(([x, y]) => [-x, y]), ...this.pins.filter(([x]) => Math.abs(x) <= MIN_GAP / 2)]);
  }

  _board() {
    return makeCustomBoard(this.day, { pins: this.pins, name: this.el.querySelector('.ab-name').value });
  }

  _check() {
    const b = this._board();
    this.checked = b;
    const out = this.el.querySelector('.ab-result');
    const share = (n) => `${Math.round((n / b.check.hits.reduce((a, c) => a + c, 0)) * 100)}%`;
    out.innerHTML = `${b.check.ok ? '<b class="ok">✓ Passes</b>' : `<b class="bad">✗ ${b.check.reasons.join('; ')}</b>`}
      <span>Where 84 test balls went: ${b.slots.map((s, i) => `<i style="color:${THEME_COLORS[s.theme]}">${s.jackpot ? '★' : '■'} ${share(b.check.hits[i])}</i>`).join(' ')}</span>`;
    this.el.querySelector('[data-act="try"]').disabled = !b.check.ok;
    this.el.querySelector('[data-act="copy"]').disabled = !b.check.ok;
    this.el.querySelector('[data-act="board-add"]').disabled = !b.check.ok;
  }

  _try() {
    if (!this.checked?.check.ok) return;
    sessionStorage.setItem(TRY, JSON.stringify({ name: this.checked.pattern, pins: this.pins }));
    location.reload();
  }

  _untry() {
    sessionStorage.removeItem(TRY);
    location.reload();
  }

  _copy() {
    const entry = { date: this.el.querySelector('.ab-date').value || dateOf(this.day + 1), name: this.el.querySelector('.ab-name').value || 'Special', pins: this.pins.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
    const text = JSON.stringify(entry);
    const out = this.el.querySelector('.ab-out');
    out.hidden = false;
    out.value = text;
    out.select();
    navigator.clipboard?.writeText(text).catch(() => {});
    this.el.querySelector('.ab-result').insertAdjacentHTML('beforeend', '<span>Copied. Paste it into the <b>"boards"</b> list in custom.json (a comma between entries).</span>');
  }

  _testDrop(x) {
    this.world = createWorld(this._board(), (performance.now() * 1000) >>> 0);
    this.ball = drop(this.world, x);
    this.landed = null;
    this._animate();
  }

  _animate() {
    if (this.raf) return;
    let last = performance.now();
    const frame = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (this.ball && !this.landed) {
        for (const e of step(this.world, dt)) this.landed = e.type === 'landed' ? e.slot : { lost: true };
      }
      this._draw();
      const busy = (this.ball && !this.landed) || (this.flash && now < this.flash.until);
      this.raf = busy ? requestAnimationFrame(frame) : 0;
    };
    this.raf = requestAnimationFrame(frame);
  }

  _draw() {
    const ctx = this.ctx;
    const P = (x, y) => [(x + BOARD.inner + M) * K, (TOP - y) * K];
    const { inner, slots, field, pin, ball } = BOARD;
    ctx.fillStyle = '#8e5b31';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    // where nails may go, and the drop band
    const [fx0, fy0] = P(-inner, field.y1);
    const [fx1, fy1] = P(inner, field.y0);
    ctx.fillStyle = 'rgba(255,240,200,.12)';
    ctx.fillRect(fx0, fy0, fx1 - fx0, fy1 - fy0);
    const [ax0, ay] = P(-BOARD.aim, BOARD.dropY);
    const [ax1] = P(BOARD.aim, BOARD.dropY);
    ctx.strokeStyle = 'rgba(255,225,77,.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ax0, ay);
    ctx.lineTo(ax1, ay);
    ctx.stroke();
    // slots (the day's), rails
    const board = this.checked || generateBoard(this.day, 0);
    for (const s of board.slots) {
      const [x0, y0] = P(s.x0, slots.y1);
      const [x1, y1] = P(s.x1, slots.y0);
      ctx.fillStyle = THEME_COLORS[s.theme];
      ctx.globalAlpha = s === this.landed ? 1 : 0.6;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = '#4f3020';
    for (const sx of [-1, 1]) {
      const [x] = P(sx * (inner + 0.008), 0);
      ctx.fillRect(x - 0.008 * K, P(0, BOARD.H / 2)[1], 0.016 * K, P(0, slots.y0)[1]);
    }
    // nails
    ctx.fillStyle = '#fff0b8';
    for (const [x, y] of this.pins) {
      const [px, py] = P(x, y);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(3, pin * K * 1.6), 0, Math.PI * 2);
      ctx.fill();
    }
    // the test ball, and a "too close" ring
    if (this.ball && !this.landed?.lost) {
      const [bx, by] = P(this.ball.x, this.ball.y);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(bx, by, ball * K, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.flash && performance.now() < this.flash.until) {
      const [px, py] = P(this.flash.x, this.flash.y);
      ctx.strokeStyle = '#ff3b3b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, MIN_GAP * K, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ------------------------------------------------------------ prizes

  _prizes() {
    const $ = (s) => this.el.querySelector(s);
    const sets = new Map((this.content?.sets || []).map((s) => [s.id, s]));
    $('.ap-pools').innerHTML = [
      ...Object.keys(MACHINES).map((m) => {
        const names = (this.pools?.[m]?.sets || []).map((id) => sets.get(id)).filter(Boolean).map((s) => `${escapeHtml(s.name)} (${s.pieces.length} → ★${s.premiums.length})`);
        return `<p><b>${MACHINE_NAMES[m]}</b>: ${names.join(', ') || 'nothing'}</p>`;
      }),
      ...(this.content?.problems || []).map((p) => `<p class="bad">Left out: ${escapeHtml(p)}</p>`),
    ].join('');
    if (this.prizeWired) return;
    this.prizeWired = true;
    this._setPicks();
    $('.as-machine').addEventListener('change', () => this._setPicks());
    for (const sel of ['.as-name', '.as-from', '.as-until']) $(sel).addEventListener('input', () => this._setCheck());
    $('.as-pieces').addEventListener('change', () => this._setCheck());
    $('.as-premiums').addEventListener('change', () => this._setCheck());
    const update = () => this._prizePreview();
    $('.ap-file').addEventListener('change', () => {
      const f = $('.ap-file').files[0];
      if (!f) return;
      if (/\.glb$/i.test(f.name)) $('.ap-type').value = 'figurine';
      else if ($('.ap-type').value === 'figurine') $('.ap-type').value = 'sticker';
      if (!$('.ap-name').value) $('.ap-name').value = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      update();
    });
    $('.ap-type').addEventListener('change', update);
  }

  async _prizePreview() {
    const $ = (s) => this.el.querySelector(s);
    const f = $('.ap-file').files[0];
    if (!f) return;
    // (one address per file chosen: a preview of the same file as another type reuses it)
    if (this.previewFile !== f) {
      URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = URL.createObjectURL(f);
      this.previewFile = f;
    }
    const type = $('.ap-type').value;
    this.previews = (this.previews || 0) + 1;
    const prize = { id: `preview-${this.previews}`, name: $('.ap-name').value, type, file: this.previewUrl };
    const img = $('.ap-preview img');
    const note = $('.ap-preview p');
    note.textContent = 'Making it…';
    const url = await prizeRender(prize, this.renderer).catch(() => null);
    img.hidden = !url;
    if (url) img.src = url;
    note.textContent = url ? '' : 'That file would not make a prize (a PNG for stickers and pins, a GLB for figurines).';
    const machines = Object.keys(MACHINES).filter((m) => MACHINES[m] === type).map((m) => MACHINE_NAMES[m]);
    $('.ap-where').innerHTML = `Upload <b>${escapeHtml(f.name)}</b> to public/custom/ and copy this into custom.json's prizes. Then put it in a set (below): as a piece, for ${machines.join(', ')}; or as a premium, in any set.`;
    $('[data-act="prize-copy"]').disabled = !url;
    $('[data-act="prize-add"]').disabled = !url;
  }

  _prizeCopy() {
    const $ = (s) => this.el.querySelector(s);
    const f = $('.ap-file').files[0];
    if (!f) return;
    const name = $('.ap-name').value || f.name;
    const entry = { id: slugOf(name) || 'prize', name, type: $('.ap-type').value, file: f.name };
    const text = JSON.stringify(entry);
    const out = $('.ap-out');
    out.hidden = false;
    out.value = text;
    out.select();
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  /** The set maker's choices: the machine's kind of prize for pieces, anything for premiums. */
  _setPicks() {
    const $ = (s) => this.el.querySelector(s);
    const type = MACHINES[$('.as-machine').value];
    const all = [...(this.content?.prizes.values() || [])];
    const box = (p, name) => `<label><input type="checkbox" name="${name}" value="${escapeHtml(p.id)}"> ${escapeHtml(p.name)}</label>`;
    $('.as-pieces').innerHTML = all.filter((p) => p.type === type).map((p) => box(p, 'piece')).join('') || '<p>No prizes of that kind yet.</p>';
    $('.as-premiums').innerHTML = all.map((p) => box(p, 'premium')).join('');
    this._setCheck();
  }

  /** The set as custom.json would have it, and whether it adds up. */
  _setEntry() {
    const $ = (s) => this.el.querySelector(s);
    const picked = (name) => [...this.el.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
    const name = $('.as-name').value.trim();
    const entry = { id: slugOf(name), name, machine: $('.as-machine').value, pieces: picked('piece'), premiums: picked('premium') };
    if ($('.as-from').value) entry.from = $('.as-from').value;
    if ($('.as-until').value) entry.until = $('.as-until').value;
    const problems = [];
    const ok = customSets([entry], this.content?.prizes || new Map(), problems).length === 1;
    return { entry, ok, problems };
  }

  _setCheck() {
    const $ = (s) => this.el.querySelector(s);
    const { entry, ok, problems } = this._setEntry();
    const taken = (this.content?.sets || []).some((s) => s.id === entry.id);
    $('.as-check').innerHTML = !entry.name
      ? 'Give it a name.'
      : taken
        ? `<span class="bad">There's already a set called ${escapeHtml(entry.id)}.</span>`
        : ok
          ? `${entry.pieces.length} piece${entry.pieces.length > 1 ? 's' : ''}, turned in for ${entry.premiums.length > 1 ? `one of ${entry.premiums.length} premiums` : 'its premium'}.`
          : `<span class="bad">${escapeHtml(problems[0] || '')}</span>`;
    $('[data-act="set-copy"]').disabled = !ok || taken;
    $('[data-act="set-add"]').disabled = !ok || taken;
  }

  _setCopy() {
    const { entry, ok } = this._setEntry();
    if (!ok) return;
    const text = JSON.stringify(entry);
    const out = this.el.querySelector('.as-out');
    out.hidden = false;
    out.value = text;
    out.select();
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  // ------------------------------------------------------------ the store's live list

  /** Change the live list (`change(draft)`), save it, and show the result. */
  async _change(change, done, where) {
    if (!this.live) await this._loadLive();
    if (!this.live) return this._say('Couldn’t load the store’s list.', true, where);
    const draft = structuredClone(this.live.custom);
    for (const k of ['prizes', 'sets', 'boards', 'radio']) draft[k] ??= [];
    draft.art ??= { gacha: ['', '', '', ''], droppingsBoard: '' };
    change(draft);
    const r = await saveLive(draft, this.live.version);
    if (!r.ok) {
      if (r.status === 409) this.live = null;
      return this._say(r.error, true, where);
    }
    this._took(r);
    this._say(`${done || 'Saved'}. Reload to see it in the store.${r.problems?.length ? ` (${r.problems.length} thing${r.problems.length > 1 ? 's' : ''} left out: see the Store tab)` : ''}`, false, where);
    return r;
  }

  /** A saved list's answer: keep it, and the prize and set pickers follow it. */
  _took(r) {
    this.live = { custom: r.custom, version: r.version };
    this.problems = r.problems || prizeContent(r.custom).problems;
    this.content = prizeContent(r.custom);
    if (this.prizeWired) this._setPicks();
    if (!this.el.querySelector('[data-page="store"]').hidden) this._store();
  }

  async _loadLive() {
    const r = await loadLive();
    if (!r.ok) return;
    this.live = { custom: r.custom || {}, version: r.version || 0 };
    this.problems = prizeContent(this.live.custom).problems;
  }

  /** What happened: on the Store tab's first line, and under the tool it came from (`where`, a selector). */
  _say(text, bad = false, where = null) {
    const now = this.el.querySelector('.st-now');
    if (now) now.innerHTML = bad ? `<span class="bad">${escapeHtml(text)}</span>` : escapeHtml(text);
    if (where) this.el.querySelector(where)?.insertAdjacentHTML('beforeend', `<span class="${bad ? 'bad' : 'ok'}"> ${escapeHtml(text)}</span>`);
  }

  async _store() {
    const $ = (s) => this.el.querySelector(s);
    if (!this.storeWired) {
      this.storeWired = true;
      $('.st-upload').addEventListener('change', () => this._upload([...$('.st-upload').files]));
      $('.st-art').addEventListener('change', (e) => {
        const sel = e.target.closest('select');
        if (sel) this._change((d) => (sel.dataset.art === 'droppingsBoard' ? (d.art.droppingsBoard = sel.value) : (d.art.gacha[Number(sel.dataset.art)] = sel.value)), 'Art saved');
      });
    }
    if (!this.live) await this._loadLive();
    const [{ files = [] }] = await Promise.all([listFiles()]);
    this.files = files;
    const c = this.live?.custom || {};
    const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
    $('.st-files').innerHTML = files.map((f) => `<li><a href="${escapeHtml(f.url)}" target="_blank" rel="noopener">${escapeHtml(f.name)}</a> <span>${size(f.size)}</span></li>`).join('') || '<li>None yet.</li>';
    const images = files.filter((f) => /\.(png|jpg|webp)$/.test(f.url));
    const pick = (key, label, value) =>
      `<label>${label} <select data-art="${key}"><option value="">The store's own</option>${images.map((f) => `<option value="${escapeHtml(f.url)}"${f.url === value ? ' selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}</select></label>`;
    $('.st-art').innerHTML = [0, 1, 2, 3].map((i) => pick(i, `Capsule machine ${i + 1} label`, c.art?.gacha?.[i])).join('') + pick('droppingsBoard', 'Moose Droppings board picture', c.art?.droppingsBoard);
    const songs = files.filter((f) => f.url.endsWith('.mp3'));
    $('.st-song').innerHTML = songs.map((f) => `<option value="${escapeHtml(f.url)}">${escapeHtml(f.name)}</option>`).join('') || '<option value="">Upload an MP3 first</option>';
    const rm = (kind, id, label) => `<li>${label} <button class="btn ghost" type="button" data-remove="${kind}" data-id="${escapeHtml(id)}">Remove</button></li>`;
    $('.st-radio').innerHTML = (c.radio || []).map((t, i) => rm('radio', i, `${escapeHtml(t.artist || '')}${t.artist ? ' – ' : ''}${escapeHtml(t.title || t.file)}`)).join('') || '<li>No songs: the radio plays the store’s own.</li>';
    $('.st-items').innerHTML = [
      ...(c.prizes || []).map((p) => rm('prizes', p.id, `Prize: <b>${escapeHtml(p.name || p.id)}</b> (${escapeHtml(p.type)})`)),
      ...(c.sets || []).map((s) => rm('sets', s.id, `Set: <b>${escapeHtml(s.name || s.id)}</b>`)),
      ...(c.boards || []).map((b) => rm('boards', b.date, `Board: <b>${escapeHtml(b.name)}</b> on ${escapeHtml(b.date)}`)),
    ].join('') || '<li>Nothing yet: the machines give the store’s own.</li>';
    $('.st-problems').innerHTML = (this.problems || []).map((p) => `<span class="bad">Left out: ${escapeHtml(p)}</span>`).join('<br>');
    $('.st-json').value = JSON.stringify(c, null, 2);
    if (!$('.st-now').textContent) $('.st-now').textContent = this.live?.version ? `Saved list, version ${this.live.version}.` : 'Nothing saved yet: the store uses the custom.json it was built with.';
  }

  async _upload(files) {
    for (const f of files) {
      this._say(`Uploading ${f.name}…`);
      const r = await uploadFile(f);
      this._say(r.ok ? `Uploaded ${f.name}.` : `${f.name}: ${r.error}`, !r.ok);
    }
    this.el.querySelector('.st-upload').value = '';
    this._store();
  }

  _remove(kind, id) {
    this._change((d) => {
      if (kind === 'radio') d.radio.splice(Number(id), 1);
      else if (kind === 'boards') d.boards = d.boards.filter((b) => b.date !== id);
      else d[kind] = d[kind].filter((x) => x.id !== id);
    }, 'Removed');
  }

  _songAdd() {
    const $ = (s) => this.el.querySelector(s);
    const file = $('.st-song').value;
    if (!file) return;
    const song = { file, artist: $('.st-artist').value.trim() || undefined, title: $('.st-title').value.trim() || undefined };
    this._change((d) => d.radio.push(song), 'Song added');
  }

  async _jsonSave() {
    let custom;
    try {
      custom = JSON.parse(this.el.querySelector('.st-json').value);
    } catch (err) {
      return this._say(`That isn't JSON: ${err.message}`, true);
    }
    this._change((d) => {
      for (const k of Object.keys(d)) delete d[k];
      Object.assign(d, custom);
    });
  }

  async _publish() {
    const btn = this.el.querySelector('[data-act="publish"]');
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed');
      btn.textContent = 'Sure? Players will see it';
      setTimeout(() => {
        btn.classList.remove('armed');
        btn.textContent = 'Publish to brutalbuster.com';
      }, 4000);
      return;
    }
    btn.disabled = true;
    const r = await publishLive();
    btn.disabled = false;
    btn.classList.remove('armed');
    btn.textContent = 'Publish to brutalbuster.com';
    this._say(r.ok ? 'Published: brutalbuster.com has it now.' : r.error, !r.ok);
  }

  /** The prize being previewed, uploaded and added. */
  async _prizeAdd() {
    const $ = (s) => this.el.querySelector(s);
    const f = $('.ap-file').files[0];
    if (!f) return;
    const up = await uploadFile(f);
    if (!up.ok) return this._say(up.error, true, '.ap-where');
    const name = $('.ap-name').value || f.name;
    const entry = { id: slugOf(name) || 'prize', name, type: $('.ap-type').value, file: up.url };
    this._change((d) => (d.prizes = [...d.prizes.filter((p) => p.id !== entry.id), entry]), `${name} added (put it in a set to give it out)`, '.ap-where');
  }

  _setAdd() {
    const { entry, ok } = this._setEntry();
    if (ok) this._change((d) => (d.sets = [...d.sets.filter((s) => s.id !== entry.id), entry]), `${entry.name} added`, '.as-check');
  }

  /** The board in the editor, on its date: checked again as it'll be kept (rounded), then saved as checked. */
  _boardAdd() {
    const entry = { date: this.el.querySelector('.ab-date').value || dateOf(this.day + 1), name: this.el.querySelector('.ab-name').value || 'Special', pins: this.pins.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
    if (!makeCustomBoard(this.day, entry).check.ok) return this._say('Rounded for keeping, it no longer passes: move a nail and check again.', true, '.ab-result');
    this._change((d) => (d.boards = [...d.boards.filter((b) => b.date !== entry.date), { ...entry, checked: true }]), `Board saved for ${entry.date}`, '.ab-result');
  }

  // ------------------------------------------------------------ templates

  _templates() {
    const list = this.el.querySelector('.at-list');
    if (list.childElementCount) return;
    const art = fillerArt();
    const items = [
      ...art.gacha.map((c, i) => ({ c, name: `gacha-${i + 1}.png`, label: `Capsule machine ${i + 1} label`, size: ART_SIZES.gacha })),
      { c: art.droppingsBoard, name: 'droppings-board.png', label: 'Moose Droppings board picture', size: ART_SIZES.droppingsBoard },
    ];
    for (const it of items) {
      const a = document.createElement('a');
      a.className = 'at-item';
      a.download = it.name;
      a.href = it.c.toDataURL('image/png');
      a.innerHTML = `<img alt="" src="${a.href}"><b>${it.label}</b><span>${it.size[0]} × ${it.size[1]} · ${it.name}</span>`;
      list.appendChild(a);
    }
  }
}
