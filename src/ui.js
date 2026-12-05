// DOM overlays: splash, HUD, the hint bar, held-tape panel, the couch's Stand up, store directory.
import { escapeHtml, makeCanvas } from './util.js';
import { shelfName, synopsis } from './catalog.js';
import { mountGamePanel } from './arcade-ui.js';
import { barcodeSvg } from './barcode.js';
import { cardNumber } from './membership.js';

/** What the membership card's barcode says, scanned. */
const BARCODE = 'Created by Lavarinth';

/** A little VHS cassette (the streak stamps: a day you rented a tape). */
const CASSETTE =
  '<svg viewBox="0 0 20 13" aria-hidden="true"><rect x="0.7" y="0.7" width="18.6" height="11.6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="6.2" cy="5.6" r="1.9" fill="currentColor"/><circle cx="13.8" cy="5.6" r="1.9" fill="currentColor"/><path d="M4.2 12.3 5.6 9.4h8.8l1.4 2.9" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
/** A little clock face (the card: when today's tokens reset). */
const CLOCK =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 3.6V7l2.4 1.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

/** A ticked box (the card's Earn list: all of today's earned). */
const CHECK =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="0.75" y="0.75" width="12.5" height="12.5" rx="2.5" fill="currentColor"/><path d="M3.6 7.2 6 9.6l4.6-5" fill="none" stroke="#14101e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const $ = (sel, root = document) => root.querySelector(sel);
// (the graphics button's tooltip, for each setting)
const GRAPHICS_TITLES = {
  hd: 'Graphics: the sharpest',
  sd: 'Graphics: lighter, for slower devices',
  ps1: 'Graphics: like a 1995 console game',
};

export class UI {
  constructor() {
    this.splash = $('#splash');
    this.hud = $('#hud');
    this.resumeHint = $('#resume-hint');
    this.inspect = $('#inspect');
    this.seat = $('#seat');
    this.remote = $('#remote');
    this.directory = $('#directory');
    this.card = $('#card');
    this.receipt = $('#receipt');
    this.toasts = $('#toasts');
    addEventListener('resize', () => this._placeToasts());
    this.play = $('#play');
    this.car = $('#car');
    this.hints = $('#hints');
    this.mode = 'splash';
    this.target = null; // what the hint bar says you're aiming at
    this.crosshair = $('#crosshair');
    this.canvas = $('#scene');
    this.handlers = {};

    $('#btn-enter').addEventListener('click', () => this.handlers.enter?.());
    $('#btn-find').addEventListener('click', () => this.handlers.find?.());
    $('#btn-admin').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.handlers.admin?.();
    });
    $('#btn-card').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.handlers.card?.();
    });
    this.receipt.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="close"]') || e.target === this.receipt) this.handlers.closeReceipt?.();
    });
    this.card.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="close"]') || e.target === this.card || e.target.classList.contains('card-wrap')) this.handlers.closeCard?.();
    });
    $('#btn-sound').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.handlers.sound?.();
    });
    $('#btn-graphics').addEventListener('click', (e) => {
      e.currentTarget.blur(); // so Space / Enter don't press it again later
      this.handlers.graphics?.();
    });
    this.play.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="stand"]')) this.handlers.stand?.();
    });
    this.inspect.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act) this.handlers[act]?.();
    });
    this.car.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act], [data-view]');
      if (!b) return;
      b.blur();
      if (b.dataset.view) this.handlers.carView?.(b.dataset.view);
      else this.handlers[b.dataset.act]?.();
    });
    this.seat.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="stand"]')) this.handlers.standUp?.();
    });
    this.remote.addEventListener('click', (e) => {
      const b = e.target.closest('[data-remote]');
      if (!b) return;
      b.blur(); // so Space doesn't press it again
      this.handlers.remote?.(b.dataset.remote);
    });
    $('#btn-crouch').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.handlers.crouch?.();
    });
    this.directory.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="close"]') || e.target === this.directory) this.handlers.closeDirectory?.();
    });

    // drag to turn the held box (a quick click or tap flips it round)
    const drag = $('.inspect-drag');
    let last = null;
    drag.addEventListener('pointerdown', (e) => {
      last = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY };
      drag.setPointerCapture(e.pointerId);
      this.handlers.dragStart?.();
    });
    drag.addEventListener('pointermove', (e) => {
      if (!last) return;
      this.handlers.drag?.(e.clientX - last.x, e.clientY - last.y);
      last.x = e.clientX;
      last.y = e.clientY;
    });
    const release = (e) => {
      if (!last) return;
      const tap = e.type === 'pointerup' && Math.hypot(e.clientX - last.sx, e.clientY - last.sy) < 5;
      last = null;
      this.handlers.dragEnd?.();
      if (tap) this.handlers.flip?.();
    };
    drag.addEventListener('pointerup', release);
    drag.addEventListener('pointercancel', release);
  }

  on(name, fn) {
    this.handlers[name] = fn;
  }

  brand(store) {
    document.querySelectorAll('.brand-name').forEach((el) => (el.textContent = store.name));
    document.querySelectorAll('.brand-sub').forEach((el) => (el.textContent = store.subtitle || ''));
    $('.tagline').textContent = store.tagline || '';
    document.title = titleCase(store.name); // (just the name: VIDEO is only on the sign)
    const credit = $('#splash-credit');
    if (store.channelUrl) {
      credit.innerHTML = `Every tape on these shelves comes from <a href="${escapeHtml(store.channelUrl)}" target="_blank" rel="noopener">${escapeHtml(store.channelName || 'our friends')}</a> on YouTube.`;
    } else {
      credit.textContent = 'Rare VHS transfers, shelved like it’s 1994.';
    }
  }

  splashStatus(text, count = '') {
    $('#splash-status').textContent = text;
    $('#splash-count').textContent = count;
  }

  /** The sales floor's thumbnails coming in, as a percentage; then every room's tapes in stock. */
  splashProgress(done, total, stock) {
    const pct = Math.round((done / total) * 100);
    $('#splash-bar').style.width = `${pct}%`;
    if (done < total) this.splashStatus('RESTOCKING SHELVES', `${pct}%`);
    else this.splashStatus('ALL TAPES SHELVED', `${stock.toLocaleString('en-US')} IN STOCK`);
  }

  /** A shared link brought them here for a tape: say which, and that Enter goes to it. */
  splashTape(video) {
    const p = $('.splash-tape');
    p.hidden = !video;
    if (!video) return;
    $('strong', p).textContent = video.title;
    if (!this.guestChoice) $('#btn-enter').textContent = 'Enter and find it ▶';
  }

  /**
   * Who's at the door (account.js): a member ("Signed in as …", and Sign out), or, where
   * there are accounts, the choice: sign in with Twitch, or come in as a guest.
   */
  splashAccount({ available, user }, { signIn, signOut }) {
    const line = $('.splash-member');
    const twitch = $('#btn-twitch');
    const enter = $('#btn-enter');
    this.guestChoice = available && !user;
    $('.splash-actions').classList.remove('pending');
    twitch.hidden = !this.guestChoice;
    if (user) {
      line.hidden = false;
      line.innerHTML = `Signed in as <b>${escapeHtml(user.name)}</b> · <button type="button" class="link">Sign out</button>`;
      $('button', line).addEventListener('click', signOut);
    } else if (this.guestChoice) {
      enter.textContent = 'Enter as guest';
      enter.classList.replace('primary', 'ghost');
      line.hidden = false;
      line.textContent = 'Guest tokens and prizes are gone once the browser closes.';
      twitch.addEventListener('click', signIn);
    }
  }

  splashReady() {
    const b = $('#btn-enter');
    b.disabled = false;
    (this.guestChoice ? $('#btn-twitch') : b).focus({ preventScroll: true });
  }

  setMode(mode) {
    this.mode = mode;
    document.body.dataset.mode = mode;
    requestAnimationFrame(() => this._placeToasts()); // (once the new mode's panels are laid out)
    const inStore = mode !== 'splash';
    this.splash.hidden = mode !== 'splash';
    this.hud.hidden = !inStore || mode === 'inspect' || mode === 'play' || mode === 'sit' || mode === 'car';
    this.play.hidden = mode !== 'play';
    this.car.hidden = mode !== 'car';
    // 'paused' = mouse released (Esc): the store stays visible, a click recaptures the mouse
    this.resumeHint.hidden = mode !== 'paused';
    document.body.classList.toggle('mouse-free', mode === 'paused');
    this.inspect.hidden = mode !== 'inspect';
    this.seat.hidden = mode !== 'sit';
    this.directory.hidden = mode !== 'directory';
    this.card.hidden = mode !== 'card';
    this.receipt.hidden = mode !== 'receipt';
    this.canvas.classList.toggle('blurred', mode === 'splash' || mode === 'directory' || mode === 'card' || mode === 'receipt');
    if (mode !== 'walk') this.hover(null);
    this._refreshHints();
  }

  /**
   * Still for a couple of seconds (main.js decides): the hint bar fades in, and on a
   * touchscreen the labelled halves. Moving fades them out again.
   */
  setStill(still) {
    if (still === this.still) return;
    this.still = still;
    document.body.classList.toggle('still', still);
  }

  /** Both halves of the touchscreen have been used: from now on the hint bar's line will do. */
  setTouchLearned() {
    document.body.classList.add('touch-learned');
    this._refreshHints();
  }

  /** What the hint bar shows: what you're aiming at, else the mode's own hint (if any). */
  _refreshHints() {
    const touch = document.body.classList.contains('touch');
    let show = '';
    if (this.mode === 'walk') show = this.target ? 'target' : !touch || document.body.classList.contains('touch-learned') ? 'walk' : '';
    else if (this.mode === 'inspect') show = 'inspect';
    this.hints.dataset.show = show;
  }

  /** The VCR's remote: `state` is { paused, subtitles }, or false to hide it. (No title: it's on the screen.) */
  showRemote(state) {
    const key = state ? `${state.paused}|${state.subtitles}` : '';
    if (key === this.remoteKey) return;
    this.remoteKey = key;
    this.remote.hidden = !state;
    if (!state) return;
    $('.remote-pause', this.remote).textContent = state.paused ? '▶' : '❚❚';
    $('[data-remote="pause"]', this.remote).setAttribute('aria-label', state.paused ? 'Play' : 'Pause');
    $('[data-remote="subtitles"]', this.remote).setAttribute('aria-pressed', String(state.subtitles));
  }

  /** The touchscreen's Crouch toggle. */
  setCrouch(on) {
    $('#btn-crouch').setAttribute('aria-pressed', String(on));
  }

  /** Show whether the store's sound is on (the HUD toggle). */
  setSound(on) {
    $('#btn-sound').setAttribute('aria-pressed', String(on));
  }

  /** Show the graphics setting, 'hd' | 'sd' | 'ps1' (the HUD button steps through them). */
  setGraphics(level) {
    const b = $('#btn-graphics');
    b.dataset.level = level;
    $('.gfx-level', b).textContent = level.toUpperCase();
    b.title = GRAPHICS_TITLES[level];
  }

  /** The control panel for the machine being played. */
  showPlay(game, { isTouch, status }) {
    $('.pp-title', this.play).textContent = game.title;
    $('.pp-sub', this.play).textContent = game.subtitle;
    $('[data-act="stand"] kbd', this.play).hidden = isTouch;
    this.playRefresh = mountGamePanel($('.pp-body', this.play), game, { isTouch, status });
    this.playRefresh();
    this.play.classList.remove('leaving');
  }

  refreshPlay() {
    this.playRefresh?.();
  }

  /** Fade the panel while standing back up. */
  leavePlay() {
    this.play.classList.add('leaving');
    this.playRefresh = null;
  }

  /** Your car's panel: the view tabs and Free look (the tray of prizes under them is car-dress.js's). */
  showCar({ views, view }) {
    this.car.classList.remove('drivein');
    $('.pp-title', this.car).textContent = 'Your car';
    $('.pp-sub', this.car).textContent = '';
    $('.car-views', this.car).innerHTML = views
      .map((v) => `<button class="btn ${v.id === view ? '' : 'ghost'}" type="button" role="tab" aria-selected="${v.id === view}" data-view="${v.id}">${escapeHtml(v.label)}</button>`)
      .join('');
    const free = $('.car-free', this.car); // (lit while you're looking round)
    free.classList.toggle('ghost', view !== 'free');
    free.setAttribute('aria-pressed', String(view === 'free'));
  }

  /** The car radio's row in the panel: what's on ({ title, on, tracks }); none without tracks. */
  setRadio({ title, on, tracks, volume }) {
    const row = $('.car-radio', this.car);
    row.hidden = !tracks;
    row.classList.toggle('off', !on);
    $('.cr-title', row).textContent = title; // (muted: greyed out, and the button says Unmute)
    $('[data-act="radioToggle"]', row).textContent = on ? 'Mute' : 'Unmute';
    $('[data-act="radioVolume"]', row).textContent = `Vol ${volume}`;
  }

  /** In your car at the drive-in: what's on (`feature`), and whether it's showtime (`live`). */
  showDriveIn({ feature, live }) {
    this.car.classList.add('drivein');
    $('.pp-title', this.car).textContent = feature?.title || 'Nothing tonight';
    $('.pp-sub', this.car).textContent = live ? '' : 'Showtime at dusk';
    $('.car-views', this.car).innerHTML = '';
  }

  /** What the crosshair is on ({ aisle, title, hint }), or null: the hint bar says. */
  hover(info) {
    this.target = info;
    this.crosshair.classList.toggle('on', Boolean(info));
    if (info) {
      $('.ht-aisle', this.hints).textContent = info.aisle.toUpperCase();
      $('.ht-title', this.hints).textContent = info.title;
      $('.ht-act', this.hints).textContent = info.hint;
    }
    this._refreshHints();
  }

  /**
   * The held-tape panel. `set` ({ title, part, count }) when the tape came out of a box
   * set: a strip with ◀ ▶ to swap it for the box's other tapes. `swapped` skips the
   * panel's slide-in (the same box, another tape).
   */
  showInspect(video, aisle, { canGrab, note, set = null, swapped = false }) {
    const p = $('.inspect-panel');
    if (!swapped) {
      p.style.animation = 'none';
      void p.offsetWidth;
      p.style.animation = '';
    }
    const strip = $('.ip-set', p);
    strip.hidden = !set;
    if (set) {
      $('.ip-set-label', strip).innerHTML = `<b>${escapeHtml(set.title)}</b>Tape ${set.part + 1} of ${set.count} in the box`;
      $('[data-act="prevTape"]', strip).disabled = set.part === 0;
      $('[data-act="nextTape"]', strip).disabled = set.part === set.count - 1;
    }
    $('.ip-aisle .dot').style.background = aisle?.color || '#ffc61a';
    $('.ip-aisle .name').textContent = shelfName(aisle).toUpperCase();
    $('.ip-title').textContent = video.title;
    $('.ip-meta').textContent = [video.year, video.duration].filter(Boolean).join('  ·  ');
    const blurb = synopsis(video.description);
    $('.ip-desc').textContent = blurb;
    $('.ip-desc').hidden = !blurb;
    $('[data-act="grab"]', p).disabled = !canGrab;
    const yt = $('.ip-yt');
    yt.hidden = !video.youtubeId;
    if (video.youtubeId) yt.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.youtubeId)}`;
    const n = $('.ip-note');
    n.hidden = !note;
    n.textContent = note || '';
  }

  // ------------------------------------------------------------ directory

  /** `ensure(video)`, if given, paints a cover that isn't painted yet (the other rooms' come later). */
  buildDirectory(catalog, atlas, onPick, ensure = null) {
    this.dirState = { aisle: 'all', q: '' };
    const nav = $('.dir-aisles');
    const mk = (id, label, color) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.aisle = id;
      b.innerHTML = `${color ? `<span class="dot" style="background:${escapeHtml(color)}"></span>` : ''}${escapeHtml(label)}`;
      b.setAttribute('aria-pressed', id === 'all' ? 'true' : 'false');
      nav.appendChild(b);
    };
    // the sales floor's aisles, then one button per other room (Streams)
    const areas = Object.values(catalog.areas || {}).filter((a) => a.videos.length);
    const everything = [...catalog.videos, ...areas.flatMap((a) => a.videos)];
    mk('all', 'All tapes');
    catalog.aisles.forEach((a) => mk(a.id, a.name, a.color));
    areas.forEach((a) => mk(`area:${a.id}`, a.name, a.color));
    nav.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-aisle]');
      if (!b) return;
      this.dirState.aisle = b.dataset.aisle;
      nav.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      render();
    });
    // the row scrolls sideways: its ends fade where there are more aisles past them, and a
    // mouse wheel scrolls it too
    const edges = () => {
      nav.classList.toggle('more-l', nav.scrollLeft > 2);
      nav.classList.toggle('more-r', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2);
    };
    nav.addEventListener('scroll', edges, { passive: true });
    window.addEventListener('resize', edges);
    nav.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || nav.scrollWidth <= nav.clientWidth) return;
      e.preventDefault();
      nav.scrollLeft += e.deltaY;
    });
    this._dirEdges = edges;
    const input = $('input', this.directory);
    input.addEventListener('input', () => {
      this.dirState.q = input.value.trim().toLowerCase();
      render();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('.dir-item', this.directory)?.click();
    });
    const grid = $('.dir-grid');
    grid.addEventListener('click', (e) => {
      const item = e.target.closest('.dir-item');
      if (item) onPick(item.dataset.id);
    });
    const LIMIT = 240;
    const byTitle = new Intl.Collator(undefined, { numeric: true }); // (localeCompare with options makes one per call)
    const render = () => {
      const { aisle, q } = this.dirState;
      const list = everything.filter(
        (v) => (aisle === 'all' || v.aisle === aisle || aisle === `area:${v.area}`) && (!q || v.title.toLowerCase().includes(q) || v.description.toLowerCase().includes(q)),
      );
      list.sort((a, b) => byTitle.compare(a.title, b.title));
      grid.innerHTML = '';
      const frag = document.createDocumentFragment();
      for (const v of list.slice(0, LIMIT)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dir-item';
        btn.dataset.id = v.id;
        const c = makeCanvas(160, 280);
        ensure?.(v);
        atlas.blit(v.id, c.getContext('2d'), 160, 280);
        btn.appendChild(c);
        const t = document.createElement('div');
        t.className = 't';
        t.textContent = v.title;
        const a = document.createElement('div');
        a.className = 'a';
        // (a stream's "year" is whatever year its title mentions, not when it aired: leave it off)
        a.textContent = [shelfName(catalog.aisleById.get(v.aisle)), !v.area && v.year].filter(Boolean).join(' · ');
        btn.append(t, a);
        frag.appendChild(btn);
      }
      grid.appendChild(frag);
      $('.dir-count').textContent =
        list.length > LIMIT ? `Showing ${LIMIT} of ${list.length} tapes — search to narrow it down` : `${list.length} tape${list.length === 1 ? '' : 's'}`;
    };
    this.renderDirectory = render;
  }

  openDirectory() {
    this.renderDirectory?.();
    requestAnimationFrame(() => this._dirEdges?.()); // (once it's laid out)
    const input = $('input', this.directory);
    setTimeout(() => input.focus({ preventScroll: true }), 30);
  }

  // ------------------------------------------------------------ membership

  /** The token count on the HUD chip (with a little bump when it goes up). */
  setTokens(n) {
    const el = $('.token-count');
    const before = Number(el.textContent) || 0;
    el.textContent = String(n);
    if (n > before) {
      const chip = $('#btn-card');
      chip.classList.remove('bump');
      void chip.offsetWidth;
      chip.classList.add('bump');
    }
  }

  /** Show the Admin button (admin mode on) or not. */
  setAdmin(on) {
    $('#btn-admin').hidden = !on;
  }

  /** A pop-up with just a line of text ("Admin mode on"), after a highlighted part ("KEYS ACQUIRED") if there's one. */
  notice(text, bold = '') {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `${bold ? `<b>${escapeHtml(bold)}</b>` : ''}${text ? `<span>${escapeHtml(text)}</span>` : ''}`;
    this._addToast(t);
    setTimeout(() => t.remove(), 4000);
    return t;
  }

  /** Put a toast up, bottom middle, just above whatever's docked at the bottom. */
  _addToast(t) {
    this.toasts.appendChild(t);
    this._placeToasts();
  }

  /**
   * Toasts sit in the middle at the bottom, above the hint bar and the remote (#bottom)
   * and, where they're docked down there, the prize corner's or the held tape's panel.
   * Measured when a toast goes up and when the mode changes (not every frame); the hint
   * bar keeps its room while faded out, so the toasts don't jump when it comes and goes.
   * At a machine with its panel docked at the bottom (a phone), above the panel is the
   * game itself, and every play spends tokens: there they go up top instead.
   */
  _placeToasts() {
    if (!this.toasts.firstChild) return;
    const h = innerHeight;
    const cx = innerWidth / 2;
    let top = h;
    for (const el of document.querySelectorAll('#bottom, .play-panel, .inspect-panel')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue; // hidden
      if (r.bottom < h * 0.6 || r.left > cx + 160 || r.right < cx - 160) continue; // not under the toasts
      top = Math.min(top, r.top);
    }
    const up = this.mode === 'play' && top < h;
    this.toasts.classList.toggle('up', up);
    this.toasts.style.bottom = up ? '' : `${Math.round(Math.max(h - top + 12, 24))}px`;
  }

  /**
   * A "+15 TOKENS · Day 2 in a row" pop-up. Ones that come together (the welcome and the
   * day's visit, on Enter) make one pop-up: the total, and the biggest one's reason.
   */
  toast(event) {
    if (!event?.amount) return;
    const now = performance.now();
    const last = this._lastToast;
    let t;
    if (last && now - last.at < 1500 && last.el.isConnected && Math.sign(last.amount) === Math.sign(event.amount)) {
      t = last.el;
      last.amount += event.amount;
      if (Math.abs(event.amount) > Math.abs(last.top)) [last.top, last.note] = [event.amount, event.note];
      clearTimeout(last.timer);
      t.style.animation = 'none';
      void t.offsetWidth; // (so the fade-out starts over)
      t.style.animation = '';
    } else {
      t = document.createElement('div');
      t.className = 'toast';
      this._addToast(t);
      this._lastToast = { el: t, amount: event.amount, top: event.amount, note: event.note };
    }
    const l = this._lastToast;
    l.at = now;
    const n = Math.abs(l.amount);
    t.innerHTML = `<b>${l.amount > 0 ? '+' : '−'}${n} TOKEN${n === 1 ? '' : 'S'}</b>${l.note ? `<span>${escapeHtml(l.note)}</span>` : ''}`;
    l.timer = setTimeout(() => t.remove(), 4000);
  }

  /** Fill in the membership card from the member's state (see membership.js). */
  /**
   * The membership card (`s`: membership.js's state). `holder`: a member's Twitch account
   * (account.js): their name, number, since they followed the channel, and their sub tier
   * (Tier 2: PREMIUM, Tier 3: PLATINUM, with a shimmer). A guest's is a Valued Member's.
   */
  showCard(s, { rewards, holder = null, counts = null, now = Date.now() }) {
    const c = this.card;
    const card = $('.member-card', c);
    const tier = holder?.tier || 0;
    card.classList.toggle('tier-2', tier === 2);
    card.classList.toggle('tier-3', tier === 3);
    $('.mc-kind b', c).textContent = tier === 3 ? 'PLATINUM MEMBER' : tier === 2 ? 'PREMIUM MEMBER' : 'MEMBER';
    this._holo(card);
    $('.mc-name', c).textContent = holder?.name || 'Valued Member';
    $('.mc-number', c).textContent = cardNumber(holder?.memberNo || s.memberNo);
    $('.mc-since-date', c).textContent = new Date(holder?.since || s.since).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const code = $('.mc-barcode', c);
    if (!code.firstChild) code.innerHTML = barcodeSvg(BARCODE);
    $('.mc-token-count', c).textContent = String(s.tokens);
    $('.cp-streak', c).textContent = String(s.streak);
    $('.cp-best', c).textContent = String(s.best);
    $('.cp-visits', c).textContent = String(s.visits);
    $('.cp-hours', c).innerHTML = hoursMinutes(s.watchSec);
    // the last two weeks, a stamp for each day you came in (today last), with a cassette on
    // the days you rented a tape
    const stamps = $('.cp-stamps', c);
    stamps.innerHTML = '';
    const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const days = new Set(s.stamps);
    const rented = new Set(s.history.filter((h) => h.checkedOut).map((h) => dayOf(new Date(h.at))));
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      const key = dayOf(d);
      const dot = document.createElement('i');
      dot.className = days.has(key) ? 'on' : '';
      dot.title = `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}${rented.has(key) ? ' · rented a tape' : ''}`;
      if (rented.has(key)) dot.innerHTML = CASSETTE;
      stamps.appendChild(dot);
    }
    const r = rewards;
    // two to a row, the amount first, then today's count (a tick once it's all earned); the
    // names short, to fit, and the details on hover (the coin's the same as on the machines)
    const coin = (n) => `<span class="price"><span class="token-coin" aria-hidden="true"></span>${n}</span>`;
    const milestones = Object.entries(r.MILESTONES);
    const k = counts || {};
    const count = (c) => (c ? `<span class="count${c.n >= c.cap ? ' done' : ''}">${c.n >= c.cap ? CHECK : ''}${c.n}/${c.cap}</span>` : '');
    $('.cp-earn', c).innerHTML = [
      ['Visit', `Daily visit: ${r.VISIT}, and +${r.STREAK_STEP} for each day in a row, up to ${r.VISIT + r.STREAK_CAP}`, `${r.VISIT}–${r.VISIT + r.STREAK_CAP}`, k.visit],
      ['Streaks', `At ${milestones.map(([d, n]) => `${d} days in a row: ${n.toLocaleString()}`).join('; ')}`, `${milestones[0][1]}–${milestones.at(-1)[1].toLocaleString()}`],
      ['Lounge', `Every ${r.WATCH_MINUTES} minutes a tape plays in the lounge, up to ${r.WATCH_DAILY_CAP} a day`, 1, k.watch],
      ['Drive-in', `${r.DRIVEIN_MINUTES} minutes of the drive-in's feature, once a day`, r.DRIVEIN, k.drivein],
      ['Full tape', `A tape watched to the end in the lounge, up to ${r.FINISH_DAILY_CAP} a day`, r.FINISH, k.finish],
      ['Return', `Be kind, rewind: back through the drop box on time, up to ${r.RETURN_DAILY_CAP} a day`, r.RETURN, k.return],
    ].map(([what, how, n, today]) => `<li title="${escapeHtml(how)}"${today && today.n >= today.cap ? ' class="capped"' : ''}>${coin(n)}<span class="what">${what}</span>${count(today)}</li>`).join('');
    this._resetClock();
    const list = $('.cp-history', c);
    list.innerHTML = s.history.length
      ? s.history.map((h) => `<li><span class="t">${escapeHtml(h.title)}</span><span class="m${h.finished ? ' done' : ''}">${h.late ? '<b class="late">LATE</b> ' : ''}${h.finished ? '✓ ' : ''}${hoursMinutes(h.watchSec)}</span></li>`).join('')
      : '<li class="empty">Nothing yet.</li>';
  }

  /**
   * Beside Earn: how long until the day's caps reset (your midnight), in hours, and in
   * minutes in the last hour. Kept up to date while the card's open.
   */
  _resetClock() {
    const el = $('.cp-reset', this.card);
    const tick = () => {
      if (this.card.hidden) return clearInterval(this._resetTimer);
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const min = Math.ceil((midnight - now) / 60000);
      el.innerHTML = `${CLOCK}${min > 60 ? `${Math.floor(min / 60)}h` : `${min}m`}`;
      el.title = `Today's tokens reset at midnight, in ${min > 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`}`;
    };
    clearInterval(this._resetTimer);
    tick();
    this._resetTimer = setInterval(tick, 20000);
  }

  /**
   * A subscriber's holographic card tilts after the pointer, its foil and glare with it
   * (style.css, the --rx/--ry/--mx/--my it sets); left alone, it sways by itself.
   */
  _holo(card) {
    if (card.dataset.holo) return;
    card.dataset.holo = '1';
    const vars = ['--rx', '--ry', '--mx', '--my'];
    card.addEventListener('pointermove', (e) => {
      if (!card.matches('.tier-2, .tier-3') || e.pointerType === 'touch') return;
      const r = card.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      card.classList.add('tilting');
      card.style.setProperty('--ry', `${((x - 0.5) * 22).toFixed(2)}deg`);
      card.style.setProperty('--rx', `${((0.5 - y) * 16).toFixed(2)}deg`);
      card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
    });
    card.addEventListener('pointerleave', () => {
      card.classList.remove('tilting');
      for (const v of vars) card.style.removeProperty(v);
    });
  }

  /**
   * The card's prizes, a set at a time: `sets` ({ id, name, pieces, premiums, complete },
   * pieces and premiums [{ id, name, count }]): its pieces, then under a line the premiums
   * it's turned in for (no words: a little mystery), the ones you have with a slow golden
   * glint round them, each you haven't got dimmed, and Turn in once you've every piece (a
   * second press to be sure: `onTurnIn(id)`). `others`: the rest of what you've won (pieces
   * of sets that have gone).
   */
  showCollection({ sets, others, picture, onTurnIn }) {
    const box = $('.cp-prizes', this.card);
    const fig = (p) =>
      `<figure data-id="${escapeHtml(p.id)}" title="${escapeHtml(p.name)}"${p.count ? '' : ' class="missing"'}><span class="cp-pic">${p.count > 1 ? `<b>×${p.count}</b>` : ''}</span><figcaption>${escapeHtml(p.name)}</figcaption></figure>`;
    const html = sets.map(
      (s) => `<section class="cp-set" data-set="${escapeHtml(s.id)}">
        <header><b>${escapeHtml(s.name)}</b><span>${s.pieces.filter((p) => p.count).length}/${s.pieces.length}</span>${s.complete ? `<button class="btn primary" type="button" data-turnin="${escapeHtml(s.id)}">Turn in</button>` : ''}</header>
        <div class="cp-grid cp-pieces">${s.pieces.map(fig).join('')}</div>
        <hr class="cp-for">
        <div class="cp-grid cp-prem">${s.premiums.map(fig).join('')}</div>
      </section>`,
    );
    if (others.length) html.push(`<section class="cp-set"><header><b>Also won</b></header><div class="cp-grid">${others.map(fig).join('')}</div></section>`);
    box.innerHTML = html.join('') || '<p class="cp-empty">Nothing yet.</p>';
    // sets of the same height side by side, tallest first (so a row of the grid has no gaps
    // under its shorter sets); measured as laid out, as how many fit a row depends on the
    // width. "Also won" stays last.
    const sections = [...box.querySelectorAll('.cp-set[data-set]')];
    const tall = new Map(sections.map((el) => [el, el.offsetHeight]));
    sections
      .map((el, i) => ({ el, i, h: tall.get(el) }))
      .sort((a, b) => b.h - a.h || a.i - b.i)
      .forEach(({ el }) => box.insertBefore(el, box.querySelector('.cp-set:not([data-set])')));
    box.querySelectorAll('figure').forEach((f) => {
      picture(f.dataset.id)?.then((url) => {
        if (url) f.querySelector('.cp-pic').style.backgroundImage = `url(${url})`;
      });
    });
    box.querySelectorAll('[data-turnin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        // (the first press lights up the pieces it'll use, and asks)
        const picked = btn.closest('.cp-set').querySelectorAll('.cp-pieces figure');
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed');
          btn.textContent = 'Swap them?';
          picked.forEach((f) => f.classList.add('picked'));
          setTimeout(() => {
            btn.classList.remove('armed');
            if (btn.disabled) return;
            btn.textContent = 'Turn in';
            picked.forEach((f) => f.classList.remove('picked'));
          }, 4000);
          return;
        }
        btn.disabled = true;
        btn.textContent = 'Turning in…';
        onTurnIn(btn.dataset.turnin);
      });
    });
  }

  /** The checkout's rental slip, printed. */
  showReceipt({ video, aisle, store, memberNo, now, due }) {
    const date = (d) => d.toLocaleDateString(undefined, { month: '2-digit', day: '2-digit', year: '2-digit' });
    const time = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    $('.slip-body', this.receipt).innerHTML = `
      <h3>${escapeHtml(store.name)} ${escapeHtml(store.subtitle || '')}</h3>
      <div class="c">OPEN 24 HOURS</div>
      <hr>
      <div class="row"><span>${date(now)}</span><span>${time}</span></div>
      <div class="row"><span>MEMBER</span><span>#${escapeHtml(cardNumber(memberNo))}</span></div>
      <hr>
      <div class="title">${escapeHtml(video.title)}</div>
      <div>${escapeHtml(aisle || '')}${video.duration ? ` · ${escapeHtml(video.duration)}` : ''}</div>
      <div class="row"><span>RENTAL</span><span>2 DAYS</span></div>
      <hr>
      <div class="row big"><span>DUE BACK</span><span>${date(due)}</span></div>
      <div class="row"><span>BY</span><span>11:59 PM</span></div>
      <div class="row"><span>LATE RETURNS</span><span>NO TOKENS</span></div>
      <div class="row big"><span>TOTAL</span><span>$0.00</span></div>
      <hr>
      <div class="c">BE KIND, PLEASE REWIND</div>
      <div class="barcode"></div>
      <div class="c">THANK YOU!</div>`;
  }

  fatal(title, detail) {
    const el = $('#fatal');
    el.innerHTML = `<div class="box"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(detail)}</p></div>`;
    el.hidden = false;
    this.splash.hidden = true;
  }
}

/** The lounge time, as markup: 0m · 45m · 1h · 1h 40m · 16h 40m · 120h (past 10 hours, whole hours). */
function hoursMinutes(sec) {
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  const unit = (n, u) => `${n}<small>${u}</small>`;
  if (!h) return unit(m, 'm');
  return h >= 10 || !(m % 60) ? unit(h, 'h') : `${unit(h, 'h')}${unit(m % 60, 'm')}`;
}

function titleCase(s) {
  return String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
