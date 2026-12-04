// Admin mode: tools for making the store's own content (docs/custom.md), for staff where
// the store has a server (src/roles.js: owners, admins, mods), anyone without one. On with ?admin
// in the address, or Ctrl+Shift+A, which opens this panel (remembered in this browser;
// ?admin=0 or the panel's "Turn admin mode off" turn it off). Nothing here changes the live store: it makes files and settings to
// upload (public/custom/), and "Try it" previews only in this browser.
//   - Moose Droppings board editor: place nails, check the board the way the daily ones
//     are checked, drop test balls, try it at the stall, copy it for custom.json.
//   - Prizes, Games, Store, and the Moose Droppings tab's boards and backdrops (an admin,
//     signed in where the store's server runs: staging): admin-content.js.
//   - Templates: the filler art at the right sizes, to paint over.
//   - Staff (owners and admins): who's an admin or mod (admin-content.js).
//   - Testing (owners and admins): set this browser's own state for trying things by hand (the front door,
//     tokens, prizes, the rental's due time, the visit streak, the sky). It changes only
//     what's kept in this browser, through the `testing` hooks main.js hands the panel.
import { BOARD, MIN_GAP, cleanPins, createWorld, dateOf, dayNumber, drop, generateBoard, makeCustomBoard, step, PATTERNS } from './droppings-physics.js';
import { fillerArt, ART_SIZES } from './prizes.js';
import { ContentEditor } from './admin-content.js';
import { preparePicture } from './upload-prep.js';
import { PICTURES } from './custom-check.js';
import { customUrl } from './custom.js';
import { escapeHtml } from './util.js';
import { can } from './roles.js';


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
   * `role`: this visitor's (src/roles.js): which tabs they get.
   */
  constructor({ onClose, onOff, renderer, testing, live = {}, role = 'owner', videos = [], endcaps = {} }) {
    this.videos = videos; // (every tape, the Store tab's picks: { id, title, area })
    this.endcaps = endcaps; // (how many endcaps of each label the store has: { 'Staff Pick': 2, … })
    this.role = role;
    this.onClose = onClose;
    this.onOff = onOff;
    this.renderer = renderer;
    this.testing = testing;
    this.editable = Boolean(live.edit); // (the store's content can be changed here: an admin, on staging)
    this.canPublish = Boolean(live.publish);
    this.editing = null; // the board from your boards open in the editor (its id), if one is
    this.boardImage = null; // { existing } or { upload }: the board's own backdrop
    this.el = document.createElement('section');
    this.el.id = 'admin';
    this.el.className = 'overlay';
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="admin-card">
        <header>
          <h2>Admin</h2>
          <nav class="admin-tabs">
            <button type="button" data-tab="board" aria-pressed="true">Moose Droppings</button>
            <button type="button" data-tab="prizes" aria-pressed="false"${live.edit ? '' : ' hidden'}>Prizes</button>
            <button type="button" data-tab="games" aria-pressed="false"${live.edit ? '' : ' hidden'}>Games</button>
            <button type="button" data-tab="store" aria-pressed="false"${live.edit ? '' : ' hidden'}>Store</button>
            <button type="button" data-tab="templates" aria-pressed="false">Art templates</button>
            <button type="button" data-tab="staff" aria-pressed="false"${live.edit && can(role, 'staff') ? '' : ' hidden'}>Staff</button>
            <button type="button" data-tab="testing" aria-pressed="false"${can(role, 'testing') ? '' : ' hidden'}>Testing</button>
          </nav>
          <button class="btn ghost" data-act="off" type="button">Turn admin mode off</button>
          <button class="btn ghost" data-act="close" type="button">Close <kbd>Q</kbd></button>
        </header>
        <div class="ce-draft" hidden></div>
        <p class="ce-toast" hidden></p>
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
            <p class="ab-editing" hidden></p>
            <label>Name <input class="ab-name" maxlength="24" value="Special"></label>
            <label>Pin to a date (Pacific; optional) <input class="ab-date" type="date"></label>
            ${
              live.edit
                ? `<label class="ce-check"><input type="checkbox" class="ab-out-of-rotation"> Leave out of the daily rotation</label>
            <div class="ce-art ab-image"><div class="ce-art-pic ce-backsplash"></div><div><b>Its own backdrop</b> <span class="ce-hint">(optional) ${PICTURES.backsplash.w} × ${PICTURES.backsplash.h} px, ${PICTURES.backsplash.ratio}</span>
              <label class="btn ghost ce-upload">Choose… <input type="file" class="ab-image-file" accept=".png,.jpg,.jpeg,.webp" hidden></label>
              <button class="btn ghost" type="button" data-act="image-none">None</button><p class="ce-notes ab-image-notes"></p></div></div>`
                : ''
            }
            <div class="ab-row">
              <button class="btn" data-act="try" type="button" disabled>Try it at the stall</button>
              <button class="btn" data-act="copy" type="button" disabled${live.edit ? ' hidden' : ''}>Copy for custom.json</button>
              <button class="btn primary" data-act="board-save" type="button" disabled${live.edit ? '' : ' hidden'}>Save to your boards</button>
              <button class="btn ghost" data-act="board-new" type="button" hidden>Start a new one</button>
            </div>
            <p class="ab-trying" hidden>You're trying a board at the stall (this tab only). <button class="btn ghost" data-act="untry" type="button">Stop</button></p>
            <textarea class="ab-out" readonly hidden></textarea>
          </div>
          ${live.edit ? '<div class="ce-library"></div>' : ''}
        </div>
        <div class="admin-body" data-page="prizes" hidden><div class="ce-prizes"></div></div>
        <div class="admin-body" data-page="games" hidden><div class="ce-games"></div></div>
        <div class="admin-body" data-page="store" hidden><div class="ce-store"></div></div>
        <div class="admin-body" data-page="staff" hidden><div class="ce-staff"></div></div>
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
    if (!this.editable) $('.ab-date').value = dateOf(this.day + 1); // (custom.json's boards need one)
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
      else if (act === 'board-save') this._boardSave();
      else if (act === 'board-new') this.openBoard(null);
      else if (act === 'image-none') this._boardImage(null);
      if (e.target.closest('[data-ce="reload"]')) location.reload();
      const view = e.target.closest('[data-ce="preview"], [data-ce="live-view"]')?.dataset.ce;
      if (view) {
        // (the store built from the draft, or back to the live one: ?draft in the address)
        const url = new URL(location.href);
        if (view === 'preview') url.searchParams.set('draft', '');
        else url.searchParams.delete('draft');
        location.assign(url);
      }
    });
    $('.ab-image-file')?.addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const r = await preparePicture(f, 'backsplash');
      $('.ab-image-notes').innerHTML = r.error ? `<span class="bad">${escapeHtml(r.error)}</span>` : `${r.width} × ${r.height} px.${r.notes.length ? ` <span class="warn">${escapeHtml(r.notes.join(' '))}</span>` : ''}`;
      if (!r.error) this._boardImage({ upload: r });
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
    // (the content tabs only where there's content to edit: an admin, on staging)
    if (!this.editable && ['prizes', 'games', 'store', 'staff'].includes(name)) name = 'board';
    if ((name === 'staff' && !can(this.role, 'staff')) || (name === 'testing' && !can(this.role, 'testing'))) name = 'board';
    this.el.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === name)));
    this.el.querySelectorAll('.admin-body').forEach((p) => (p.hidden = p.dataset.page !== name));
    this.el.querySelector('.ce-toast').hidden = true;
    if (name === 'templates') this._templates();
    if (name === 'testing') this._status();
    if (this.editable) {
      this.content ??= new ContentEditor(this);
      if (name === 'prizes') this.content.prizes();
      if (name === 'games') this.content.games();
      if (name === 'store') this.content.store();
      if (name === 'staff') this.content.staff();
      this.content.draftBar();
      if (name === 'board') this.content.library();
    }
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
    this.el.querySelector('[data-act="board-save"]').disabled = !b.check.ok;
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

  // ------------------------------------------------------------ your boards

  /** Open one of your boards in the editor (null: start a new one). */
  openBoard(board) {
    const $ = (s) => this.el.querySelector(s);
    this.editing = board?.id || null;
    this._set(board ? board.pins : []);
    $('.ab-name').value = board?.name || 'Special';
    $('.ab-date').value = board?.date || '';
    $('.ab-out-of-rotation').checked = board ? !board.rotation : false;
    this._boardImage(board?.image ? { existing: board.image } : null);
    $('.ab-editing').hidden = !board;
    $('.ab-editing').textContent = board ? `Editing ${board.name}: Save puts your changes over it.` : '';
    $('[data-act="board-new"]').hidden = !board;
    $('[data-act="board-save"]').disabled = true;
    this._tab('board');
    this.el.querySelector('.admin-body[data-page="board"]').scrollTop = 0;
  }

  _boardImage(image) {
    this.boardImage = image;
    const url = image?.upload?.url || (image?.existing && customUrl(image.existing));
    const pic = this.el.querySelector('.ab-image .ce-art-pic');
    if (pic) pic.style.backgroundImage = url ? `url(${url})` : '';
  }

  /** Save the board in the editor to your boards: checked again as it'll be kept (rounded) first. */
  async _boardSave() {
    const $ = (s) => this.el.querySelector(s);
    const pins = this.pins.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
    const name = $('.ab-name').value || 'Special';
    if (!makeCustomBoard(this.day, { pins, name }).check.ok) return this.content.toast('Rounded for keeping, it no longer passes: move a nail and check again.', true);
    const r = await this.content.saveBoard({ id: this.editing, name, pins, date: $('.ab-date').value, rotation: !$('.ab-out-of-rotation').checked, image: this.boardImage });
    if (r?.ok && r.id) this.editing = r.id;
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
