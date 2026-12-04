// Admin mode's content tabs (admin.js hosts them; an admin, where the store's server runs:
// staging), on the records worker/catalog.js keeps:
//   - Prizes: every set as a box of its items, like the membership card, with a + to add
//     one; an item opens in an editor (its file, name, premium or not, a figurine's turn,
//     who made and changed it and when, retire / restore, delete once retired). + New set makes one: its name,
//     its type, and optionally its capsule-machine label and Moose Droppings backdrop.
//   - Games: each machine's way of picking its set (at random each month, a monthly
//     rotation in order, or one set for some dates), and what it gives this month.
//   - Moose Droppings: your boards (saved from the editor, admin.js) and the backdrops that
//     take turns behind the nails, each More often … Rare.
//   - Store: the store itself (store-settings.js: the Staff Pick, Must See and Clerk Pick
//     endcaps' tapes, the counter's sign and the seasons' banners, what the standee by the
//     door promotes, pictures for the carpet, floor tiles and welcome mat), uploaded files
//     (in folders by where they were uploaded from, media-folders.js; owners and admins
//     delete those nothing uses),
//     the car radio, and on staging, Publish (into brutalbuster.com's draft) and Copy from
//     brutalbuster.com.
//   - Staff (owners and admins): who's an admin or mod (src/roles.js).
//   - The draft bar, over every tab, on a store with drafts (brutalbuster.com): every change
//     is a draft until an owner or admin approves it; preview it in the store, approve, discard.
// Pictures are made into what they'll be used as before uploading, and models weighed
// (upload-prep.js).
import { MACHINES, TYPES, machineSet, prizeContent } from './rewards.js';
import { PICTURES, FREQUENCIES, FREQUENCY_NAMES, MODEL_LIMITS, turnOf } from './custom-check.js';
import { change, deleteFile, listFiles, loadCatalog, loadStaff, publishLive, pullLive, setStaff, settleDraft, uploadFile } from './content-api.js';
import { live } from './custom.js';
import { ROLE_NAMES, canManage } from './roles.js';
import { checkModel, preparePicture } from './upload-prep.js';
import { UPLOAD_FOLDERS, browse } from './media-folders.js';
import { prizePicture, prizeTurntable } from './prize-models.js';
import { customUrl } from './custom.js';
import { dateOf, dayNumber } from './droppings-physics.js';
import { escapeHtml } from './util.js';
import { COUNTER_SIGN, FLOORS, MAX_PICKS, PICKS, SEASON_BANNERS, SEASON_NAMES, SIGN_LINE, STANDEE, storeSettings } from './store-settings.js';

export const MACHINE_NAMES = { 'gacha-1': 'Capsule machine 1', 'gacha-2': 'Capsule machine 2', 'gacha-3': 'Capsule machine 3', 'gacha-4': 'Capsule machine 4', droppings: 'Moose Droppings' };
const PLURAL = { sticker: 'Stickers', pin: 'Pins', figurine: 'Figurines' };
const MODES = [
  ['random', 'Random each month', 'A set picked at random each month from the sets it can use (never last month’s again, if it can help it).'],
  ['rotate', 'Rotate each month, in this order', 'One set a month, in the order below, round and round.'],
  ['fixed', 'This set, for these dates', 'One set from the start date to the end date; after that, random.'],
];
const when = (ms) => new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const who = (a) => (a ? `${escapeHtml(a.by)}, ${when(a.at)}` : '');
const esc = escapeHtml;
const sizeOf = (spec) => `${spec.w} × ${spec.h} px, ${spec.ratio}`;

export class ContentEditor {
  /** `panel`: the AdminPanel (its element and renderer, and the board editor's state). */
  constructor(panel) {
    this.panel = panel;
    this.cat = null;
    this.files = null;
  }

  async _load(force = false) {
    if (this.cat && !force) return this.cat;
    const r = await loadCatalog();
    this.cat = r.ok ? r : null;
    if (!this.cat) this.error = r.error;
    return this.cat;
  }

  /** A change, then everything again (and the open tab redrawn). `then`: on success. */
  async _do(method, path, body, then) {
    const r = await change(method, path, body);
    if (!r.ok) {
      this.toast(r.error, true);
      return r;
    }
    await this._load(true);
    this.dirty = true;
    then?.(r);
    this.redraw();
    this.draftBar();
    return r;
  }

  redraw() {
    const page = this.panel.el.querySelector('.admin-body:not([hidden])')?.dataset.page;
    if (page === 'prizes') this.prizes();
    if (page === 'games') this.games();
    if (page === 'store') this.store();
    if (page === 'board') this.library();
  }

  /** A line at the top of the open tab: what just happened. */
  toast(text, bad = false) {
    const bar = this.panel.el.querySelector('.ce-toast');
    // (with drafts, the draft bar has the way to see it)
    const see = !live.drafts && this.dirty && !bad ? ' <button class="btn ghost" type="button" data-ce="reload">Reload to see it in the store</button>' : '';
    bar.innerHTML = `<span class="${bad ? 'bad' : 'ok'}">${esc(text)}</span>${see}`;
    bar.hidden = false;
  }

  _picture(prize, el) {
    prizePicture(prize, this.panel.renderer)?.then((url) => {
      if (url) el.style.backgroundImage = `url(${url})`;
    });
  }

  // ------------------------------------------------------------ prizes

  async prizes() {
    const el = this.panel.el.querySelector('.ce-prizes');
    const cat = await this._load();
    if (!cat) return (el.innerHTML = `<p class="bad">${esc(this.error || 'Couldn’t load them')}</p>`);
    const items = (set) => cat.items.filter((i) => i.set === set.id);
    el.innerHTML = `<div class="pz-grid">
      ${cat.sets
        .map(
          (s) => `<section class="pz-set" data-set="${esc(s.id)}">
        <header><b>${esc(s.name)}</b><span class="pz-type">${PLURAL[s.type]}</span>
          <button class="btn ghost" type="button" data-pz="set">Edit set</button></header>
        <div class="pz-items">
          ${items(s)
            .map((i) => `<button type="button" class="pz-item${i.premium ? ' premium' : ''}${i.retired ? ' retired' : ''}" data-item="${esc(i.id)}" title="${esc(i.name)}${i.premium ? ' (premium)' : ''}${i.retired ? ' (retired)' : ''}"><span class="pz-pic"></span><span class="pz-name">${esc(i.name)}</span></button>`)
            .join('')}
          <button type="button" class="pz-item pz-add" data-pz="add" title="Add an item"><span class="pz-pic">+</span><span class="pz-name">Add</span></button>
        </div>
      </section>`,
        )
        .join('')}
      <button type="button" class="pz-set pz-new" data-pz="new-set"><span>+</span>New set</button>
    </div>`;
    for (const tile of el.querySelectorAll('[data-item]')) {
      const i = cat.items.find((x) => x.id === tile.dataset.item);
      const set = cat.sets.find((s) => s.id === i.set);
      this._picture({ id: i.id, type: set.type, file: i.file, premium: i.premium, turn: i.turn }, tile.querySelector('.pz-pic'));
    }
    el.onclick = (e) => {
      const setId = e.target.closest('[data-set]')?.dataset.set;
      const item = e.target.closest('[data-item]')?.dataset.item;
      const act = e.target.closest('[data-pz]')?.dataset.pz;
      if (item) this.itemEditor(cat.items.find((x) => x.id === item));
      else if (act === 'add') this.itemEditor(null, setId);
      else if (act === 'set') this.setEditor(cat.sets.find((s) => s.id === setId));
      else if (act === 'new-set') this.setEditor(null);
    };
  }

  /** The editor for one item (null: a new one, in `setId`). */
  itemEditor(item, setId = item?.set) {
    const set = this.cat.sets.find((s) => s.id === setId);
    const figurine = set.type === 'figurine';
    const draft = { name: item?.name || '', file: item?.file || '', premium: Boolean(item?.premium), turn: turnOf(item?.turn), upload: null };
    const modal = this._modal(`
      <h3>${item ? `Edit ${esc(item.name)}` : `A new ${set.type} in ${esc(set.name)}`}</h3>
      <div class="ce-edit">
        <div class="ce-preview"><span class="pz-pic"></span>${
          figurine
            ? `<div class="ce-turn" title="Turn it till it faces you: drag the picture, or use these">
            <button class="btn ghost" type="button" data-turn="-90" title="A quarter turn left">⟲</button>
            <input type="range" class="ce-turn-range" min="-180" max="180" step="1" value="${draft.turn > 180 ? draft.turn - 360 : draft.turn}" aria-label="Turn">
            <button class="btn ghost" type="button" data-turn="90" title="A quarter turn right">⟳</button>
            <output class="ce-turn-deg">${draft.turn}°</output>
          </div>`
            : ''
        }</div>
        <div class="ce-fields">
          <label>${figurine ? 'Model (GLB)' : 'Picture (PNG with a see-through background)'} <input type="file" class="ce-file" accept="${figurine ? '.glb' : '.png,.webp,.jpg,.jpeg'}"></label>
          <p class="ce-hint">${figurine ? `Up to ${MODEL_LIMITS.triangles.toLocaleString()} triangles, ${MODEL_LIMITS.texture} px textures, ${MODEL_LIMITS.meshes} parts and ${MODEL_LIMITS.bytes / 1e6} MB: heavier ones are turned away.` : `At least ${PICTURES.prize.min[0]} px across; bigger is shrunk to ${PICTURES.prize.w} px (${PICTURES.prize.ratio}).`}</p>
          <p class="ce-notes"></p>
          <label>Name <input class="ce-name" maxlength="60" value="${esc(draft.name)}"></label>
          <label class="ce-check"><input type="checkbox" class="ce-premium"${draft.premium ? ' checked' : ''}> Premium (won by turning in the set${figurine ? ', or the Moose Droppings jackpot' : ''})</label>
          ${
            item
              ? `<dl class="ce-info">
            <dt>File</dt><dd><a href="${esc(customUrl(item.file))}" target="_blank" rel="noopener">${esc(item.file)}</a></dd>
            <dt>Created</dt><dd>${who(item.created) || '—'}</dd>
            ${item.edited ? `<dt>Last edited</dt><dd>${who(item.edited)}</dd>` : ''}
            ${item.retired ? `<dt>Retired</dt><dd>${who(item.retired)}</dd>` : ''}
            <dt>Players with it</dt><dd>${item.holders}</dd>
          </dl>`
              : ''
          }
        </div>
      </div>
      <div class="ab-row ce-buttons">
        <button class="btn primary" type="button" data-ce="save">Save</button>
        <button class="btn" type="button" data-ce="cancel">Cancel</button>
        ${item && !item.retired ? '<button class="btn ghost" type="button" data-ce="retire">Retire</button>' : ''}
        ${item?.retired ? '<button class="btn ghost" type="button" data-ce="restore">Bring it back</button><button class="btn danger" type="button" data-ce="delete">Delete for good</button>' : ''}
      </div>`);
    const $ = (s) => modal.querySelector(s);
    const pic = $('.ce-preview .pz-pic');
    const prize = () => ({ id: item?.id || 'new', type: set.type, file: draft.upload ? draft.upload.url : draft.file, premium: draft.premium, turn: draft.turn });
    // (a figurine's preview is live: it turns as you drag it, or with the slider and buttons)
    let table = null;
    let frame = 0;
    const redraw = () => {
      if (!table || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        pic.style.backgroundImage = `url(${table.draw(draft.turn)})`;
      });
    };
    const show = () => {
      if (!figurine) return this._picture(prize(), pic);
      const want = prize().file;
      prizeTurntable(prize(), this.panel.renderer).then((t) => {
        if (prize().file !== want) return;
        table = t;
        redraw();
      });
    };
    const setTurn = (deg) => {
      draft.turn = turnOf(deg);
      $('.ce-turn-range').value = draft.turn > 180 ? draft.turn - 360 : draft.turn;
      $('.ce-turn-deg').textContent = `${draft.turn}°`;
      redraw();
    };
    if (figurine) {
      $('.ce-turn-range').oninput = (e) => setTurn(e.target.value);
      for (const b of modal.querySelectorAll('[data-turn]')) b.onclick = () => setTurn(draft.turn + Number(b.dataset.turn));
      // (dragging across the picture: its width is half a turn; it clicks into a quarter turn when near one)
      pic.classList.add('ce-turnable');
      pic.onpointerdown = (e) => {
        const from = { x: e.clientX, turn: draft.turn };
        pic.setPointerCapture(e.pointerId);
        pic.onpointermove = (m) => {
          const deg = from.turn + ((m.clientX - from.x) / pic.clientWidth) * 180;
          const quarter = Math.round(deg / 90) * 90;
          setTurn(Math.abs(deg - quarter) < 6 ? quarter : deg);
        };
        pic.onpointerup = pic.onpointercancel = () => (pic.onpointermove = null);
      };
    }
    if (draft.file) show();
    $('.ce-file').onchange = async () => {
      const f = $('.ce-file').files[0];
      if (!f) return;
      $('.ce-notes').textContent = 'Getting it ready…';
      if (figurine) {
        const r = await checkModel(f);
        $('.ce-notes').innerHTML = r.ok ? `${r.stats.triangles.toLocaleString()} triangles, ${r.stats.meshes} parts, textures up to ${r.stats.texture} px: fine.` : `<span class="bad">Too heavy: ${esc(r.problems.join('; '))}.</span>`;
        draft.upload = r.ok ? { file: f, url: URL.createObjectURL(f) } : null;
      } else {
        const r = await preparePicture(f, 'prize');
        $('.ce-notes').innerHTML = r.error ? `<span class="bad">${esc(r.error)}</span>` : `${r.width} × ${r.height} px.${r.notes.length ? ` <span class="warn">${esc(r.notes.join(' '))}</span>` : ''}`;
        draft.upload = r.error ? null : r;
      }
      if (!$('.ce-name').value) $('.ce-name').value = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      if (draft.upload) show();
    };
    $('.ce-premium').onchange = () => {
      draft.premium = $('.ce-premium').checked;
      if (draft.file || draft.upload) show();
    };
    modal.onclick = async (e) => {
      const act = e.target.closest('[data-ce]')?.dataset.ce;
      if (act === 'cancel') return this._close();
      if (act === 'save') {
        let file = draft.file;
        if (draft.upload) {
          const up = await uploadFile(draft.upload.file, UPLOAD_FOLDERS[figurine ? 'figurine' : 'prize']);
          if (!up.ok) return ($('.ce-notes').innerHTML = `<span class="bad">${esc(up.error)}</span>`);
          file = up.url;
        }
        if (!file) return ($('.ce-notes').innerHTML = `<span class="bad">Choose its ${figurine ? 'model' : 'picture'} first.</span>`);
        const body = { name: $('.ce-name').value, file, premium: $('.ce-premium').checked, ...(figurine ? { turn: draft.turn } : {}) };
        const r = item ? await this._do('PUT', `items/${item.id}`, body) : await this._do('POST', 'items', { ...body, set: set.id });
        if (r.ok) {
          this._close();
          this.toast(`${body.name} saved.`);
        }
      }
      if (act === 'retire' || act === 'restore') {
        const r = await this._do('POST', `items/${item.id}/${act}`);
        if (r.ok) {
          this._close();
          this.toast(act === 'retire' ? `${item.name} retired: out of its set and the machines; players keep theirs.` : `${item.name} is back in its set.`);
        }
      }
      if (act === 'delete') {
        const btn = e.target.closest('[data-ce]');
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed');
          btn.textContent = item.holders ? `Take it from ${item.holders} player${item.holders > 1 ? 's' : ''} too?` : 'Sure? It can’t be undone';
          return;
        }
        const r = await this._do('DELETE', `items/${item.id}`);
        if (r.ok) {
          this._close();
          this.toast(`${item.name} deleted${r.removedFrom ? `, and taken from ${r.removedFrom} player${r.removedFrom > 1 ? 's' : ''}` : ''}.`);
        }
      }
    };
  }

  /** The editor for a set (null: a new one): name, type (new only), label and backdrop. */
  setEditor(set) {
    const draft = { label: set?.label || '', backsplash: set?.backsplash || '', uploads: {} };
    const n = set ? this.cat.items.filter((i) => i.set === set.id).length : 0;
    const pic = (kind, title) => `<div class="ce-art" data-kind="${kind}">
        <div class="ce-art-pic ce-${kind}"></div>
        <div><b>${title}</b> <span class="ce-hint">(optional) ${sizeOf(PICTURES[kind])}</span>
          <label class="btn ghost ce-upload">Choose… <input type="file" accept=".png,.jpg,.jpeg,.webp" hidden></label>
          <button class="btn ghost" type="button" data-ce="clear-${kind}">None</button>
          <p class="ce-notes"></p></div></div>`;
    const modal = this._modal(`
      <h3>${set ? `Edit ${esc(set.name)}` : 'A new set'}</h3>
      <div class="ce-fields">
        <label>Name <input class="ce-name" maxlength="60" value="${esc(set?.name || '')}" placeholder="Two Point Hospital"></label>
        <label>Type ${set ? `<b>${PLURAL[set.type]}</b>` : `<select class="ce-type">${TYPES.map((t) => `<option value="${t}">${PLURAL[t]}</option>`).join('')}</select>`}</label>
        <p class="ce-hint">Its items are all ${set ? set.type : 'this type'}s. ${set ? '' : 'It goes in the machines that give them: stickers in capsule machine 1, pins in 2, figurines in 3, 4 and Moose Droppings.'}</p>
        ${pic('label', 'Capsule machine label')}
        ${pic('backsplash', 'Moose Droppings backdrop')}
        ${set ? `<dl class="ce-info"><dt>Created</dt><dd>${who(set.created) || '—'}</dd>${set.edited ? `<dt>Last edited</dt><dd>${who(set.edited)}</dd>` : ''}</dl>` : ''}
      </div>
      <div class="ab-row ce-buttons">
        <button class="btn primary" type="button" data-ce="save">${set ? 'Save' : 'Make the set'}</button>
        <button class="btn" type="button" data-ce="cancel">Cancel</button>
        ${set ? `<button class="btn danger" type="button" data-ce="delete"${n ? ' disabled title="Delete its items first"' : ''}>Delete set</button>` : ''}
      </div>`);
    const $ = (s) => modal.querySelector(s);
    const paint = (kind) => {
      const url = draft.uploads[kind]?.url || (draft[kind] && customUrl(draft[kind]));
      $(`.ce-${kind}`).style.backgroundImage = url ? `url(${url})` : '';
    };
    paint('label');
    paint('backsplash');
    for (const box of modal.querySelectorAll('.ce-art')) {
      const kind = box.dataset.kind;
      box.querySelector('input').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const r = await preparePicture(f, kind);
        box.querySelector('.ce-notes').innerHTML = r.error ? `<span class="bad">${esc(r.error)}</span>` : `${r.width} × ${r.height} px.${r.notes.length ? ` <span class="warn">${esc(r.notes.join(' '))}</span>` : ''}`;
        if (!r.error) draft.uploads[kind] = r;
        paint(kind);
      };
    }
    modal.onclick = async (e) => {
      const act = e.target.closest('[data-ce]')?.dataset.ce;
      if (act === 'cancel') return this._close();
      if (act?.startsWith('clear-')) {
        const kind = act.slice(6);
        draft[kind] = '';
        delete draft.uploads[kind];
        return paint(kind);
      }
      if (act === 'save') {
        const body = { name: $('.ce-name').value, label: draft.label, backsplash: draft.backsplash };
        for (const [kind, up] of Object.entries(draft.uploads)) {
          const r = await uploadFile(up.file, UPLOAD_FOLDERS[kind]);
          if (!r.ok) return this.toast(r.error, true);
          body[kind] = r.url;
        }
        const r = set ? await this._do('PUT', `sets/${set.id}`, body) : await this._do('POST', 'sets', { ...body, type: $('.ce-type').value });
        if (r.ok) {
          this._close();
          this.toast(`${body.name} saved.`);
        }
      }
      if (act === 'delete') {
        const btn = e.target.closest('[data-ce]');
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed');
          btn.textContent = 'Sure? Delete it';
          return;
        }
        const r = await this._do('DELETE', `sets/${set.id}`);
        if (r.ok) {
          this._close();
          this.toast(`${set.name} deleted.`);
        }
      }
    };
  }

  _modal(html) {
    this._close();
    const modal = document.createElement('div');
    modal.className = 'ce-modal';
    modal.innerHTML = `<div class="ce-sheet">${html}</div>`;
    this.panel.el.querySelector('.admin-card').appendChild(modal);
    this.modal = modal;
    return modal;
  }

  _close() {
    this.modal?.remove();
    this.modal = null;
  }

  // ------------------------------------------------------------ games

  async games(machine = this.machine || 'gacha-1') {
    this.machine = machine;
    const el = this.panel.el.querySelector('.ce-games');
    const cat = await this._load();
    if (!cat) return (el.innerHTML = `<p class="bad">${esc(this.error || 'Couldn’t load them')}</p>`);
    const type = MACHINES[machine];
    const usable = cat.sets.filter((s) => s.type === type);
    const saved = cat.machines[machine] || { mode: 'random', sets: [], set: '', from: '', until: '', backsplash: false };
    const draft = (this.draft?.machine === machine && this.draft) || { machine, ...structuredClone(saved) };
    this.draft = draft;
    const today = dateOf(dayNumber());
    el.innerHTML = `<div class="gm">
      <nav class="gm-list">${Object.keys(MACHINES)
        .map((m) => `<button type="button" data-machine="${m}" aria-pressed="${m === machine}"><b>${MACHINE_NAMES[m]}</b><span>${PLURAL[MACHINES[m]]}</span></button>`)
        .join('')}</nav>
      <div class="gm-edit">
        <h3>${MACHINE_NAMES[machine]} <span class="pz-type">${PLURAL[type]}</span></h3>
        ${usable.length ? '' : `<p class="warn">There are no ${type} sets yet: it gives the store’s own until there are (Prizes tab).</p>`}
        ${MODES.map(([m, title, help]) => `<label class="ce-check gm-mode"><input type="radio" name="gm-mode" value="${m}"${draft.mode === m ? ' checked' : ''}> <span><b>${title}</b><small>${help}</small></span></label>`).join('')}
        <div class="gm-rotate"${draft.mode === 'rotate' ? '' : ' hidden'}>
          <ol>${draft.sets
            .map((id, i) => {
              const s = usable.find((x) => x.id === id);
              return `<li>${esc(s?.name || id)} <span class="gm-arrows"><button class="btn ghost" type="button" data-gm="up" data-i="${i}"${i ? '' : ' disabled'}>↑</button><button class="btn ghost" type="button" data-gm="down" data-i="${i}"${i < draft.sets.length - 1 ? '' : ' disabled'}>↓</button><button class="btn ghost" type="button" data-gm="drop" data-i="${i}">✕</button></span></li>`;
            })
            .join('')}</ol>
          <div class="ab-row"><select class="gm-add">${usable.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select><button class="btn" type="button" data-gm="add"${usable.length ? '' : ' disabled'}>Add to the rotation</button></div>
        </div>
        <div class="gm-fixed"${draft.mode === 'fixed' ? '' : ' hidden'}>
          <label>Set <select class="gm-set">${usable.map((s) => `<option value="${esc(s.id)}"${s.id === draft.set ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
          <div class="ab-row"><label>From <input type="date" class="gm-from" value="${draft.from || today}"></label><label>Until <input type="date" class="gm-until" value="${draft.until}"></label></div>
          <p class="ce-hint">Dates are Pacific time. After the end date (or with none, never), it goes back to random.</p>
        </div>
        ${machine === 'droppings' ? `<label class="ce-check"><input type="checkbox" class="gm-backsplash"${draft.backsplash ? ' checked' : ''}> Override daily backsplash image with prize set image</label>` : ''}
        <div class="ab-row"><button class="btn primary" type="button" data-gm="save">Save</button><button class="btn" type="button" data-gm="reset">Undo changes</button></div>
        ${saved.edited ? `<p class="ce-hint">Last changed by ${who(saved.edited)}.</p>` : ''}
        <h3>This month</h3>
        <div class="gm-preview"></div>
      </div>
    </div>`;
    this._preview(el.querySelector('.gm-preview'), machine, draft, today);
    const read = () => {
      draft.mode = el.querySelector('input[name="gm-mode"]:checked')?.value || 'random';
      draft.set = el.querySelector('.gm-set')?.value || '';
      draft.from = el.querySelector('.gm-from')?.value || '';
      draft.until = el.querySelector('.gm-until')?.value || '';
      draft.backsplash = Boolean(el.querySelector('.gm-backsplash')?.checked);
    };
    el.onchange = () => {
      read();
      this.games(machine);
    };
    el.onclick = async (e) => {
      const m = e.target.closest('[data-machine]')?.dataset.machine;
      if (m) {
        this.draft = null;
        return this.games(m);
      }
      const act = e.target.closest('[data-gm]')?.dataset.gm;
      const i = Number(e.target.closest('[data-i]')?.dataset.i);
      if (!act) return;
      read();
      if (act === 'add') draft.sets.push(el.querySelector('.gm-add').value);
      if (act === 'drop') draft.sets.splice(i, 1);
      if (act === 'up' || act === 'down') {
        const j = act === 'up' ? i - 1 : i + 1;
        [draft.sets[i], draft.sets[j]] = [draft.sets[j], draft.sets[i]];
      }
      if (act === 'reset') this.draft = null;
      if (act === 'save') {
        const r = await this._do('PUT', `machines/${machine}`, draft);
        if (r.ok) {
          this.draft = null;
          this.toast(`${MACHINE_NAMES[machine]} saved.`);
        }
        return;
      }
      this.games(machine);
    };
  }

  /** What `machine` would have this month with `draft` as its setting: its art, set, and what it gives. */
  async _preview(el, machine, draft, today) {
    const live = await this._liveList();
    const content = prizeContent({ ...live, machines: { ...live.machines, [machine]: draft } });
    const set = content.sets.find((s) => s.id === machineSet(content, machine, today));
    const prizes = (ids) => ids.map((id) => content.prizes.get(id)).filter(Boolean);
    const droppings = machine === 'droppings';
    const art = droppings ? set.backsplash : set.label;
    el.innerHTML = `<div class="gm-card">
        <div class="gm-art ce-${droppings ? 'backsplash' : 'label'}"${art ? ` style="background-image:url(${esc(customUrl(art))})"` : ''}>${art ? '' : '<span>The store’s own art</span>'}</div>
        <div><b>${esc(set.name)}</b> <span class="pz-type">${PLURAL[set.type]}</span>
          <p class="ce-hint">It gives:</p><div class="pz-items gm-gives"></div>
          ${droppings ? '<p class="ce-hint">And the jackpot:</p><div class="pz-items gm-jackpot"></div>' : ''}
          ${droppings && draft.backsplash && !set.backsplash ? '<p class="warn">This set has no backdrop of its own: the day’s is used.</p>' : ''}
        </div></div>`;
    const tiles = (box, list) => {
      box.innerHTML = list.map((p) => `<span class="pz-item${p.premium ? ' premium' : ''}" title="${esc(p.name)}"><span class="pz-pic"></span><span class="pz-name">${esc(p.name)}</span></span>`).join('');
      [...box.children].forEach((t, k) => this._picture(list[k], t.querySelector('.pz-pic')));
    };
    tiles(el.querySelector('.gm-gives'), prizes(set.pieces));
    if (droppings) tiles(el.querySelector('.gm-jackpot'), prizes(set.premiums));
  }

  /** The live list as the game sees it (for previews): from the records. */
  async _liveList() {
    const cat = await this._load();
    return {
      sets: cat.sets.map((s) => ({ ...s, items: cat.items.filter((i) => i.set === s.id).map((i) => ({ ...i, retired: Boolean(i.retired) })) })),
      machines: cat.machines,
      backdrops: cat.backdrops,
      boards: cat.boards,
    };
  }

  // ------------------------------------------------------------ Moose Droppings: your boards and backdrops

  async library() {
    const el = this.panel.el.querySelector('.ce-library');
    if (!el) return;
    const cat = await this._load();
    if (!cat) return (el.innerHTML = `<p class="bad">${esc(this.error || 'Couldn’t load them')}</p>`);
    const override = cat.machines.droppings?.backsplash;
    el.innerHTML = `
      <section><h3>Your boards</h3>
        <p class="ce-hint">Saved from the editor above. Each takes turns with the store’s own patterns, unless it’s left out of the rotation; one pinned to a date is that day’s board.</p>
        <div class="lb-boards">${
          cat.boards
            .map(
              (b) => `<div class="lb-board" data-board="${esc(b.id)}">
          <div class="lb-pic ce-backsplash"${b.image ? ` style="background-image:url(${esc(customUrl(b.image))})"` : ''}></div>
          <div><b>${esc(b.name)}</b><span class="ce-hint">${b.date ? `Pinned to ${esc(b.date)}` : ''}${b.date && !b.rotation ? '' : ''}${b.rotation ? `${b.date ? ' · ' : ''}In the rotation` : `${b.date ? ' · ' : ''}Not in the rotation`}</span>
          <span class="ce-hint">${who(b.edited || b.created)}</span></div>
          <div class="ab-row"><button class="btn ghost" type="button" data-lb="edit">Open in the editor</button><button class="btn ghost danger" type="button" data-lb="delete">Delete</button></div></div>`,
            )
            .join('') || '<p class="ce-hint">None yet.</p>'
        }</div>
      </section>
      <section><h3>Backdrops</h3>
        ${override ? '<p class="warn">Moose Droppings is set to show its prize set’s backdrop (Games tab): these are only used when its set has none.</p>' : ''}
        <p class="ce-hint">Behind the nails, one a day, picked at random; a board’s own comes first. ${sizeOf(PICTURES.backsplash)}.</p>
        <div class="ab-row"><label class="btn ghost ce-upload">Upload… <input type="file" class="lb-upload" accept=".png,.jpg,.jpeg,.webp" multiple hidden></label>
          <label>Appears <select class="lb-freq">${FREQUENCIES.map((f) => `<option value="${f}"${f === 'normal' ? ' selected' : ''}>${FREQUENCY_NAMES[f]}</option>`).join('')}</select></label></div>
        <p class="ce-notes lb-notes"></p>
        ${FREQUENCIES.map((f) => {
          const list = cat.backdrops.filter((b) => b.frequency === f);
          return list.length
            ? `<h4>${FREQUENCY_NAMES[f]}</h4><div class="lb-drops">${list
                .map(
                  (b) => `<div class="lb-drop" data-drop="${esc(b.id)}"><div class="lb-pic ce-backsplash" style="background-image:url(${esc(customUrl(b.file))})"></div>
              <select data-lb="freq">${FREQUENCIES.map((x) => `<option value="${x}"${x === f ? ' selected' : ''}>${FREQUENCY_NAMES[x]}</option>`).join('')}</select>
              <button class="btn ghost danger" type="button" data-lb="drop-delete">Delete</button></div>`,
                )
                .join('')}</div>`
            : '';
        }).join('')}
      </section>`;
    el.onchange = async (e) => {
      if (e.target.classList.contains('lb-upload')) {
        const notes = el.querySelector('.lb-notes');
        for (const f of e.target.files) {
          const r = await preparePicture(f, 'backsplash');
          if (r.error) {
            notes.innerHTML = `<span class="bad">${esc(f.name)}: ${esc(r.error)}</span>`;
            continue;
          }
          const up = await uploadFile(r.file, UPLOAD_FOLDERS.backdrop);
          if (!up.ok) {
            notes.innerHTML = `<span class="bad">${esc(f.name)}: ${esc(up.error)}</span>`;
            continue;
          }
          await this._do('POST', 'backdrops', { file: up.url, frequency: el.querySelector('.lb-freq').value });
          if (r.notes.length) this.toast(`${f.name}: ${r.notes.join(' ')}`);
        }
      } else if (e.target.dataset.lb === 'freq') {
        await this._do('PUT', `backdrops/${e.target.closest('[data-drop]').dataset.drop}`, { frequency: e.target.value });
      }
    };
    el.onclick = async (e) => {
      const act = e.target.closest('[data-lb]')?.dataset.lb;
      const boardId = e.target.closest('[data-board]')?.dataset.board;
      const dropId = e.target.closest('[data-drop]')?.dataset.drop;
      if (act === 'edit') this.panel.openBoard(cat.boards.find((b) => b.id === boardId));
      if (act === 'delete' || act === 'drop-delete') {
        const btn = e.target.closest('[data-lb]');
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed');
          btn.textContent = 'Sure?';
          return;
        }
        if (act === 'delete') await this._do('DELETE', `boards/${boardId}`, null, () => this.toast('Board deleted.'));
        else await this._do('DELETE', `backdrops/${dropId}`, null, () => this.toast('Backdrop deleted.'));
      }
    };
  }

  /** Save the board in the editor (it's passed the check): new, or over the one opened (`id`). */
  async saveBoard({ id, name, pins, date, rotation, image }) {
    const body = { name, pins, date, rotation, image: image?.existing || '' };
    if (image?.upload) {
      const up = await uploadFile(image.upload.file, UPLOAD_FOLDERS.board);
      if (!up.ok) return this.toast(up.error, true);
      body.image = up.url;
    }
    return id ? this._do('PUT', `boards/${id}`, body, () => this.toast(`${name} saved.`)) : this._do('POST', 'boards', body, () => this.toast(`${name} saved to your boards.`));
  }

  // ------------------------------------------------------------ the draft (a store with drafts)

  /** The bar over the tabs: what's in the draft, and (owners, admins) approve or discard it. */
  async draftBar() {
    const bar = this.panel.el.querySelector('.ce-draft');
    if (!live.drafts) return;
    const cat = await this._load();
    const d = cat?.draft;
    const back = live.draft ? '<button class="btn ghost" type="button" data-ce="live-view">Back to the live store</button>' : '';
    if (!d) {
      bar.innerHTML = `<p class="ce-hint">Changes here are a draft: players see them once ${live.approve ? 'you, or another owner or admin, approve' : 'an owner or admin approves'} it.</p>${back}`;
    } else {
      const n = `${d.changes} change${d.changes === 1 ? '' : 's'}`;
      bar.innerHTML = `<p><b>Draft</b>: ${n}, started by ${who(d.started)}${d.edited && d.changes > 1 ? `; last by ${who(d.edited)}` : ''}. Players don’t see it yet.</p>
        <div class="ab-row">${live.draft ? back : '<button class="btn ghost" type="button" data-ce="preview">Preview it in the store</button>'}
        ${live.approve ? '<button class="btn primary" type="button" data-dr="approve">Approve: put it live</button><button class="btn ghost" type="button" data-dr="discard">Discard it</button>' : '<span class="ce-hint">Waiting for an owner or admin to approve it.</span>'}</div>
        <p class="ce-notes dr-notes"></p>`;
    }
    bar.hidden = false;
    bar.onclick = async (e) => {
      const btn = e.target.closest('[data-dr]');
      if (!btn) return;
      const how = btn.dataset.dr;
      if (!btn.classList.contains('armed')) {
        btn.classList.add('armed');
        btn.textContent = how === 'approve' ? 'Sure? Players will see it' : 'Sure? It’s gone for good';
        return;
      }
      btn.disabled = true;
      const r = await settleDraft(how);
      if (!r.ok) {
        btn.disabled = false;
        return (bar.querySelector('.dr-notes').innerHTML = `<span class="bad">${esc(r.error)}</span>`);
      }
      await this._load(true);
      this.redraw();
      await this.draftBar();
      this.dirty = true;
      this.toast(how === 'approve' ? `Approved: it’s live.${r.removed ? ` (${r.removed} deleted prize${r.removed > 1 ? 's' : ''} taken from players too.)` : ''}` : 'Draft discarded.');
    };
  }

  // ------------------------------------------------------------ staff (owners, admins)

  async staff() {
    const el = this.panel.el.querySelector('.ce-staff');
    const r = await loadStaff();
    if (!r.ok) return (el.innerHTML = `<p class="bad">${esc(r.error)}</p>`);
    const me = r.me;
    const roles = ['admin', 'mod'].filter((role) => canManage(me, role));
    const row = (s) => `<li><b>${esc(s.name)}</b> <span class="pz-type">${ROLE_NAMES[s.role]}</span> <span class="ce-hint">added by ${esc(s.addedBy)}, ${when(s.at)}</span>
      ${canManage(me, s.role) ? `<button class="btn ghost" type="button" data-sf="remove" data-id="${esc(s.id)}">Remove</button>` : ''}</li>`;
    el.innerHTML = `<div class="tt-grid">
      <section><h3>Staff</h3>
        <p class="ce-hint"><b>Owners</b> do everything. <b>Admins</b> do everything but add or remove admins: content, approving drafts, mods, the Testing tab. <b>Mods</b> make prize sets, games, boards and the radio${live.drafts ? ' as a draft, for an owner or admin to approve' : ''}; nothing that touches players, roles or tokens.</p>
        <ul class="st-files">
          ${r.everyone ? '<li>Everyone who gets in here is an owner.</li>' : r.owners.map((o) => `<li><b>${esc(o.name)}</b> <span class="pz-type">Owner</span></li>`).join('')}
          ${r.staff.map(row).join('')}
        </ul>
      </section>
      <section><h3>Add someone</h3>
        <p class="ce-hint">Their Twitch name. They get it the next time the store loads for them.</p>
        <div class="ab-row"><input class="sf-login" maxlength="26" placeholder="Twitch name"><select class="sf-role">${roles.map((role) => `<option value="${role}">${ROLE_NAMES[role]}</option>`).join('')}</select><button class="btn primary" type="button" data-sf="add">Add</button></div>
        <p class="ce-notes sf-notes"></p>
      </section></div>`;
    el.onclick = async (e) => {
      const act = e.target.closest('[data-sf]')?.dataset.sf;
      const notes = el.querySelector('.sf-notes');
      if (act === 'add') {
        const login = el.querySelector('.sf-login').value.trim();
        if (!login) return;
        const res = await setStaff(login, el.querySelector('.sf-role').value);
        if (!res.ok) return (notes.innerHTML = `<span class="bad">${esc(res.error)}</span>`);
        await this.staff();
        el.querySelector('.sf-notes').textContent = `${res.name} is a${res.role === 'admin' ? 'n' : ''} ${ROLE_NAMES[res.role].toLowerCase()} now.`;
      }
      if (act === 'remove') {
        const btn = e.target.closest('[data-sf]');
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed');
          btn.textContent = 'Sure?';
          return;
        }
        const res = await setStaff(null, null, btn.dataset.id);
        if (!res.ok) return (notes.innerHTML = `<span class="bad">${esc(res.error)}</span>`);
        await this.staff();
        el.querySelector('.sf-notes').textContent = `${res.name} isn’t staff any more.`;
      }
    };
  }

  // ------------------------------------------------------------ store: files, radio, publish

  async store() {
    const el = this.panel.el.querySelector('.ce-store');
    const cat = await this._load();
    const list = await listFiles();
    const files = list.files || [];
    this.fileList = { files, canDelete: Boolean(list.canDelete) };
    const songs = files.filter((f) => f.url.endsWith('.mp3'));
    el.innerHTML = `<div class="tt-grid">
      ${
        this.panel.canPublish
          ? `<section><h3>Publish</h3><p class="ce-hint">Copies everything here (prizes, sets, games, boards, backdrops, radio) into brutalbuster.com’s draft, over any draft it has. Players see it once an owner or admin approves it there.</p>
        <div class="ab-row"><button class="btn primary" type="button" data-st="publish">Publish to brutalbuster.com’s draft</button></div><p class="ce-notes st-pub"></p>
        <p class="ce-hint">Or start from what players have now: copies brutalbuster.com’s live content over everything here.</p>
        <div class="ab-row"><button class="btn" type="button" data-st="pull">Copy from brutalbuster.com</button></div><p class="ce-notes st-pull"></p></section>`
          : ''
      }
      ${this._storeSection(cat)}
      <section><h3>Car radio</h3>
        <ul class="st-radio">${(cat?.radio || []).map((t, i) => `<li>${esc(t.artist || '')}${t.artist ? ' – ' : ''}${esc(t.title || t.file)} <button class="btn ghost" type="button" data-st="song-drop" data-i="${i}">Remove</button></li>`).join('') || '<li class="ce-hint">No songs of yours: it plays the store’s own.</li>'}</ul>
        <div class="ab-row"><label class="btn ghost ce-upload">Upload an MP3… <input type="file" class="st-mp3" accept=".mp3" hidden></label></div>
        <div class="ab-row"><select class="st-song">${songs.map((f) => `<option value="${esc(f.url)}">${esc(f.name)}</option>`).join('') || '<option value="">Upload an MP3 first</option>'}</select><input class="st-artist" maxlength="60" placeholder="Artist"><input class="st-title" maxlength="80" placeholder="Title"><button class="btn" type="button" data-st="song-add">Add</button></div>
        <p class="ce-notes st-notes"></p>
      </section>
      <section class="st-filebox"></section></div>`;
    this._storeWire(el);
    this._files(el);
    el.onchange = async (e) => {
      if (!e.target.classList.contains('st-mp3')) return;
      const f = e.target.files[0];
      const up = f && (await uploadFile(f, UPLOAD_FOLDERS.song));
      el.querySelector('.st-notes').innerHTML = up?.ok ? `Uploaded ${esc(f.name)}: pick it below and add it.` : `<span class="bad">${esc(up?.error || '')}</span>`;
      if (up?.ok) this.store();
    };
    el.onclick = async (e) => {
      const act = e.target.closest('[data-st]')?.dataset.st;
      const radio = [...(cat?.radio || [])];
      if (act === 'song-add') {
        const file = el.querySelector('.st-song').value;
        if (!file) return;
        radio.push({ file, artist: el.querySelector('.st-artist').value.trim() || undefined, title: el.querySelector('.st-title').value.trim() || undefined });
        await this._do('PUT', 'radio', { radio }, () => this.toast('Song added.'));
      }
      if (act === 'song-drop') {
        radio.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
        await this._do('PUT', 'radio', { radio }, () => this.toast('Song removed.'));
      }
      if (act === 'publish' || act === 'pull') {
        const btn = e.target.closest('[data-st]');
        const label = btn.textContent;
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed');
          btn.dataset.label = label;
          btn.textContent = act === 'publish' ? 'Sure? It replaces the draft there' : 'Sure? It replaces everything here';
          return;
        }
        btn.disabled = true;
        const r = await (act === 'publish' ? publishLive() : pullLive());
        btn.disabled = false;
        btn.classList.remove('armed');
        btn.textContent = btn.dataset.label;
        const done = act === 'publish' ? 'In brutalbuster.com’s draft: approve it there to put it live.' : 'Copied: this is what brutalbuster.com’s players have.';
        el.querySelector(act === 'publish' ? '.st-pub' : '.st-pull').innerHTML = r.ok ? done : `<span class="bad">${esc(r.error)}</span>`;
        if (r.ok && act === 'pull') {
          await this._load(true);
          this.dirty = true;
        }
      }
    };
  }

  // ------------------------------------------------------------ store: the files, in folders

  /**
   * Every uploaded file, in its folder (media-folders.js): the path as a breadcrumb, the
   * folders in it, then its files, newest first. Owners and admins can delete a file that
   * nothing uses (the Worker says what does, and won't).
   */
  _files(el) {
    const box = el.querySelector('.st-filebox');
    if (!box) return;
    const { files, canDelete } = this.fileList;
    const at = this.filesAt || '';
    const here = browse(files, at);
    if (at && !here.folders.length && !here.files.length) return ((this.filesAt = at.split('/').slice(0, -1).join('/')), this._files(el));
    const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
    const parts = at ? at.split('/') : [];
    const crumbs = [['Files', ''], ...parts.map((p, i) => [p, parts.slice(0, i + 1).join('/')])]
      .map(([name, path], i) => (i === parts.length ? `<b>${esc(name)}</b>` : `<button class="st-crumb" type="button" data-fp="${esc(path)}">${esc(name)}</button>`))
      .join(' <span>/</span> ');
    const pic = (f) => (/\.(png|jpg|webp)$/.test(f.url) ? `<img class="st-thumb" src="${esc(customUrl(f.url))}" alt="" loading="lazy">` : `<span class="st-thumb st-ext">${esc(f.url.split('.').pop())}</span>`);
    const row = (f) => `<li class="st-file">${pic(f)}<span class="st-fname"><a href="${esc(customUrl(f.url))}" target="_blank" rel="noopener">${esc(f.name)}</a>
        <span class="ce-hint" title="${esc(f.usedBy.join('\n'))}">${f.usedBy.length ? esc(f.usedBy[0]) + (f.usedBy.length > 1 ? ` +${f.usedBy.length - 1}` : '') : 'Not used'}</span></span>
        <span>${size(f.size)}</span>${canDelete ? `<button class="btn ghost danger" type="button" data-fd="${esc(f.url)}">Delete</button>` : ''}</li>`;
    box.innerHTML = `<h3 class="st-crumbs">${crumbs}</h3>
      <ul class="st-files st-browse">
        ${here.folders.map((d) => `<li class="st-folder"><button type="button" data-fp="${esc(d.path)}">${esc(d.name)}/</button> <span>${d.count}</span></li>`).join('')}
        ${here.files.map(row).join('')}
        ${files.length ? '' : '<li class="ce-hint">None yet.</li>'}
      </ul>`;
    box.onclick = async (e) => {
      e.stopPropagation(); // (the tab's own clicks are the radio's and Publish's)
      const go = e.target.closest('[data-fp]');
      if (go) {
        this.filesAt = go.dataset.fp;
        return this._files(el);
      }
      const del = e.target.closest('[data-fd]');
      if (!del) return;
      const f = files.find((x) => x.url === del.dataset.fd);
      if (f.usedBy.length) return this.toast(`${f.name} is still in use: ${f.usedBy.join('; ')}.`, true);
      if (!del.classList.contains('armed')) {
        del.classList.add('armed');
        del.textContent = 'Sure? It can’t be undone';
        return;
      }
      del.disabled = true;
      const r = await deleteFile(f.url);
      if (!r.ok) {
        del.disabled = false;
        return this.toast(r.error, true);
      }
      this.fileList.files = files.filter((x) => x !== f);
      this.toast(`${f.name} deleted.`);
      this._files(el);
    };
  }

  // ------------------------------------------------------------ the store itself

  /** The Store tab's settings (store-settings.js), as a form: saved together with Save. */
  _storeSection(cat) {
    const st = (this.storeDraft = storeSettings(cat?.store));
    const counts = this.panel.endcaps || {};
    const lineInputs = (cls, own, fallback) =>
      [0, 1].map((i) => `<input class="${cls}" data-line="${i}" maxlength="${SIGN_LINE}" value="${esc(own[i] || '')}" placeholder="${esc(fallback[i] || '')}">`).join('');
    return `<section class="st-store"><h3>The store</h3>
      <p class="ce-hint">Players see these on their next visit${live.drafts ? ', once the draft’s approved' : ''}. Anything left empty keeps the store’s own.</p>
      <h4>Endcaps</h4>
      ${PICKS.map(([k, label]) => {
        const n = counts[label] || 0;
        return `<div class="st-picks" data-pick="${k}"><b>${esc(label)}</b> <span class="ce-hint">${n ? `${n} endcap${n === 1 ? '' : 's'}: each takes the next tape on the list${k === 'clerk' ? ' (the first stream on it goes on Streams’ Clerk Pick)' : ''}` : 'no endcap of this name in the store just now'}</span>
          <ul class="st-chips"></ul>
          <div class="ab-row"><input class="st-find" list="st-videos" placeholder="Add a tape: start typing its title"><button class="btn ghost" type="button" data-st="pick-add">Add</button></div></div>`;
      }).join('')}
      <datalist id="st-videos">${(this.panel.videos || []).map((v) => `<option value="${esc(v.title)}${v.area ? ' (Streams)' : ''}"></option>`).join('')}</datalist>
      <h4>Cardboard standee</h4>
      <div class="ab-row st-standee">${STANDEE.map(([k, label]) => `<label><input type="radio" name="st-standee" value="${k}"${st.standee === k ? ' checked' : ''}> ${esc(label)}</label>`).join('')}</div>
      <p class="ce-hint">Most popular needs the catalog’s view counts (each restock fetches them); Staff pick shows the first Staff Pick on the sales floor. Either falls back to the newest.</p>
      <h4>Signs</h4>
      <label class="st-sign">Under the counter ${lineInputs('st-counter', st.counter, COUNTER_SIGN)}</label>
      ${Object.keys(SEASON_BANNERS).map((k) => `<label class="st-sign">${SEASON_NAMES[k]} banner ${lineInputs(`st-season`, st.seasons[k], SEASON_BANNERS[k]).replaceAll('class="st-season"', `class="st-season" data-season="${k}"`)}</label>`).join('')}
      <p class="ce-hint">Try a season’s with <code>?season=halloween</code>, <code>winter</code> or <code>valentine</code> in the address.</p>
      <h4>Floor</h4>
      ${FLOORS.map(([k, label]) => `<div class="ce-art" data-floor="${k}">
        <div class="ce-art-pic st-floor-${k}"></div>
        <div><b>${esc(label)}</b> <span class="ce-hint">${sizeOf(PICTURES[k])}</span>
          <label class="btn ghost ce-upload">Choose… <input type="file" accept=".png,.jpg,.jpeg,.webp" hidden></label>
          <button class="btn ghost" type="button" data-st="floor-clear" data-k="${k}">The store’s own</button>
          <p class="ce-notes"></p></div></div>`).join('')}
      <div class="ab-row"><button class="btn primary" type="button" data-st="store-save">Save</button></div>
    </section>`;
  }

  /** The Store tab's form, wired up (`el`: the tab). */
  _storeWire(el) {
    const st = this.storeDraft;
    const box = el.querySelector('.st-store');
    if (!box) return;
    const videos = this.panel.videos || [];
    const byId = new Map(videos.map((v) => [v.id, v]));
    const uploads = {};
    const chips = () => {
      for (const p of box.querySelectorAll('[data-pick]')) {
        const list = st.picks[p.dataset.pick];
        p.querySelector('.st-chips').innerHTML = list.length
          ? list.map((id, i) => `<li><span>${esc(byId.get(id)?.title || `${id} (not in the store)`)}</span><button class="btn ghost" type="button" data-st="pick-drop" data-i="${i}" title="Take it off">×</button></li>`).join('')
          : '<li class="ce-hint">None: a tape at random.</li>';
      }
    };
    const floors = () => {
      for (const [k] of FLOORS) {
        const url = uploads[k]?.url || (st.floor[k] && customUrl(st.floor[k]));
        box.querySelector(`.st-floor-${k}`).style.backgroundImage = url ? `url(${url})` : '';
      }
    };
    chips();
    floors();
    for (const art of box.querySelectorAll('[data-floor]')) {
      const k = art.dataset.floor;
      art.querySelector('input').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const r = await preparePicture(f, k);
        art.querySelector('.ce-notes').innerHTML = r.error ? `<span class="bad">${esc(r.error)}</span>` : `${r.width} × ${r.height} px: saved with Save.${r.notes.length ? ` <span class="warn">${esc(r.notes.join(' '))}</span>` : ''}`;
        if (!r.error) uploads[k] = r;
        floors();
      };
    }
    // (a title typed or picked from the list: the tape whose title it is)
    const find = (text) => {
      const t = text.replace(/ \(Streams\)$/, '').trim().toLowerCase();
      return videos.find((v) => v.title.toLowerCase() === t) || videos.find((v) => v.id === text.trim());
    };
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-st]');
      const act = b?.dataset.st;
      if (!act) return;
      e.stopPropagation(); // (the tab's own clicks are the radio's and Publish's)
      const pick = b.closest('[data-pick]')?.dataset.pick;
      if (act === 'pick-add') {
        const input = b.closest('[data-pick]').querySelector('.st-find');
        const v = find(input.value);
        if (!v) return this.toast('No tape by that title: pick one from the list.', true);
        if (!st.picks[pick].includes(v.id)) st.picks[pick] = [...st.picks[pick], v.id].slice(0, MAX_PICKS);
        input.value = '';
        chips();
      }
      if (act === 'pick-drop') {
        st.picks[pick].splice(Number(b.dataset.i), 1);
        chips();
      }
      if (act === 'floor-clear') {
        st.floor[b.dataset.k] = '';
        delete uploads[b.dataset.k];
        box.querySelector(`[data-floor="${b.dataset.k}"] .ce-notes`).textContent = '';
        floors();
      }
      if (act === 'store-save') {
        st.standee = box.querySelector('[name="st-standee"]:checked')?.value || 'newest';
        st.counter = [...box.querySelectorAll('.st-counter')].map((i) => i.value.trim());
        for (const k of Object.keys(SEASON_BANNERS)) st.seasons[k] = [...box.querySelectorAll(`.st-season[data-season="${k}"]`)].map((i) => i.value.trim());
        b.disabled = true;
        for (const [k, up] of Object.entries(uploads)) {
          const r = await uploadFile(up.file, UPLOAD_FOLDERS[k]);
          if (!r.ok) {
            b.disabled = false;
            return this.toast(r.error, true);
          }
          st.floor[k] = r.url;
          delete uploads[k];
        }
        await this._do('PUT', 'store', { store: st }, () => this.toast(live.drafts ? 'Saved to the draft.' : 'Saved.'));
        b.disabled = false;
      }
    });
  }
}
