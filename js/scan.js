/** Scan a car: photo → who is it → do we already have it → log it. */
import { getAllCharacters, getCharacter, saveCharacter, slugify, resolveImage, findSameCharacter } from './store.js';
import { getCarItems, addCarItem, updateItemStatus } from './tracker.js';
import { photoToBase64 } from './imageUtils.js';
import { esc, icons, isWish, statusPill, carImageHTML, photoPickerHTML, wirePhotoPicker, uploadPhoto, toast, openDialog, MOVIES } from './ui.js';

const PASSCODE_KEY = 'cars_scan_passcode';

const ERRORS = {
  not_configured: ['Scanning isn’t switched on yet', 'The site needs its recognition key and passcode added in Vercel first. You can still log this car yourself.'],
  busy:           ['Too many scans right now', 'Wait a minute, then try the same photo again.'],
  timeout:        ['That took too long', 'Try the same photo again.'],
  rejected:       ['The photo couldn’t be read', 'Try a different photo, with the car or the name on the pack in focus.'],
  too_large:      ['The photo is too big', 'Try a different photo.'],
  offline:        ['Couldn’t reach the scanner', 'Check your connection, then try the same photo again.'],
  default:        ['The scan didn’t work', 'Try the same photo again, or log this car yourself.'],
};

let scan = null;   // { file, url, result, characterId } — kept so the view survives navigation
let runId = 0;

export function renderScan(appEl) {
  if (scan?.result)     return renderResult(appEl);
  if (scan?.running)    return renderWorking(appEl);
  if (scan?.error)      return renderError(appEl);
  renderStart(appEl);
}

function reset() {
  runId++;
  if (scan) URL.revokeObjectURL(scan.url);
  scan = null;
}

function renderStart(appEl) {
  appEl.innerHTML = `
    <div class="page page-narrow">
      <header class="page-head"><h1>Scan a car</h1><p>Take a photo to see who it is and whether you already have it.</p></header>
      <div class="scan-start">
        <div class="viewfinder" aria-hidden="true">${icons.camera}</div>
        ${photoPickerHTML({ camera: 'Take photo', upload: 'Choose photo', cls: 'btn-gold btn-big' })}
        <p class="hint">Works best with one car, in good light, with the name on the pack showing.</p>
      </div>
    </div>`;
  wirePhotoPicker(appEl, (file) => start(appEl, file));
}

function start(appEl, file) {
  reset();
  scan = { file, url: URL.createObjectURL(file) };
  run(appEl);
}

const isShowing = () => location.hash.startsWith('#/scan');

async function run(appEl) {
  const id = ++runId;
  Object.assign(scan, { running: true, error: null, result: null });
  renderScan(appEl);

  let outcome;
  try { outcome = await identify(scan.file); }
  catch (err) { console.error('Scan failed:', err); outcome = { error: 'offline' }; }
  if (id !== runId) return;

  scan.running = false;
  if (outcome.error) scan.error = outcome.error;
  else {
    scan.result = outcome;
    // An unsure answer becomes a question instead of a verdict
    scan.characterId = outcome.confidence === 'low' ? '' : outcome.characterId;
  }
  if (!isShowing()) return;
  renderScan(appEl);
  if (scan.error === 'passcode') askPasscode(appEl);
}

async function identify(file) {
  let photo;
  try { photo = await photoToBase64(file); }
  catch { return { error: 'rejected' }; }

  const characters = getAllCharacters().map(c => ({
    id: c.id, name: c.name, number: c.number || '',
    items: getCarItems(c.id).map(({ id, name, type, photo }) => ({ id, name, type, photo })),
  }));
  const res = await fetch('/api/identify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Scan-Passcode': encodeURIComponent(localStorage.getItem(PASSCODE_KEY) || '') },
    body: JSON.stringify({ ...photo, characters }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) return { error: data?.error || 'default' };
  return data;
}

function askPasscode(appEl) {
  const had = !!localStorage.getItem(PASSCODE_KEY);
  const dlg = openDialog(`
    <form class="stack">
      <h2>Scan passcode</h2>
      <p>${had ? 'That passcode didn’t work.' : 'Scanning costs a little each time, so it has its own passcode.'} You’ll only need to enter it once on this device.</p>
      <label class="field"><span>Passcode</span><input class="input" id="scanPass" type="password" autocomplete="off" required></label>
      <div class="actions"><button type="button" class="btn btn-quiet" data-close>Cancel</button><button class="btn btn-red">Save and scan</button></div>
    </form>`);
  dlg.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    localStorage.setItem(PASSCODE_KEY, dlg.querySelector('#scanPass').value.trim());
    dlg.close();
    run(appEl);
  });
}

function renderWorking(appEl) {
  appEl.innerHTML = `
    <div class="page page-narrow">
      <header class="page-head"><h1>Checking…</h1><p>Looking at the photo and your list. This can take up to a minute.</p></header>
      <div class="scan-photo is-working"><img src="${scan.url}" alt="Your photo"></div>
      <div class="actions"><button class="btn btn-quiet" id="scanCancel">Cancel</button></div>
    </div>`;
  appEl.querySelector('#scanCancel').addEventListener('click', () => { reset(); renderStart(appEl); });
}

function renderError(appEl) {
  const [title, body] = scan.error === 'passcode'
    ? ['Passcode needed', 'Enter the scan passcode to check this photo.']
    : ERRORS[scan.error] || ERRORS.default;
  appEl.innerHTML = `
    <div class="page page-narrow">
      <header class="page-head"><h1>${title}</h1><p>${body}</p></header>
      <div class="scan-photo"><img src="${scan.url}" alt="Your photo"></div>
      <div class="actions actions-start">
        <button class="btn btn-gold" id="scanRetry">${scan.error === 'passcode' ? 'Enter passcode' : 'Try again'}</button>
        <button class="btn btn-quiet" id="scanManual">Pick the character myself</button>
        <button class="btn btn-quiet" id="scanNew">New photo</button>
      </div>
    </div>`;
  appEl.querySelector('#scanRetry').addEventListener('click', () => (scan.error === 'passcode' ? askPasscode(appEl) : run(appEl)));
  appEl.querySelector('#scanNew').addEventListener('click', () => { reset(); renderStart(appEl); });
  appEl.querySelector('#scanManual').addEventListener('click', () => {
    scan.error = null;
    scan.result = { manual: true, isCar: true, characterId: '', alternativeIds: [], confidence: 'low', characterName: '', modelName: '', number: '', sponsor: '', movies: [], size: 'unknown', color: '#c1272d', reason: '', match: null };
    scan.characterId = '';
    renderResult(appEl);
  });
}

// ── Result ────────────────────────────────────────────────────
function verdict() {
  const r = scan.result;
  const char = scan.characterId ? getCharacter(scan.characterId) : null;
  if (!char) {
    if (!r.isCar) return { kind: 'unsure', title: 'No Cars die-cast found', body: 'Try another photo, or pick the character yourself.' };
    if (r.manual) return { kind: 'unsure', title: 'Who is it?', body: 'Pick the character, or add a new one.' };
    if (r.confidence === 'low' || r.characterId) {
      return { kind: 'unsure', title: 'Not sure who this is', body: r.reason || 'Pick the right one below.' };
    }
    return { kind: 'new', title: 'New character!', body: `${r.characterName || 'This car'} isn’t in your database yet.` };
  }

  const items = getCarItems(char.id);
  // The model comparison only holds for the character the scan itself chose
  const match = char.id === r.characterId ? r.match : null;
  const item  = match?.itemId && match.confidence !== 'low' ? items.find(i => i.id === match.itemId) : null;
  if (item) {
    const sure = match.confidence === 'high' && r.confidence === 'high';
    return isWish(item)
      ? { kind: 'wish', char, item, title: 'On your wishlist', body: `You want ${item.name}, and don’t have it yet.` }
      : { kind: 'owned', char, item, title: sure ? 'You already have this one' : 'You probably have this one', body: `${item.name} is in your collection.${sure ? '' : ' Compare the photos to be sure.'}` };
  }
  if (!items.length) return { kind: 'new', char, title: `You don’t have ${char.name}`, body: 'No models of this character are logged yet.' };
  const checked = match && !match.failed && match.confidence !== 'low';
  return checked
    ? { kind: 'new', char, title: `A different ${char.name}`, body: 'You have this character logged, but not this version.' }
    : { kind: 'unsure', char, title: `It’s ${char.name}`, body: 'I couldn’t tell whether you have this exact version. Check it against your models below.' };
}

function renderResult(appEl) {
  const r = scan.result;
  const v = verdict();
  const items = v.char ? getCarItems(v.char.id) : [];
  const choices = v.char ? [] : [...new Set([r.characterId, ...r.alternativeIds])].map(id => id && getCharacter(id)).filter(Boolean);
  const compareWith = v.item?.photo;

  appEl.innerHTML = `
    <div class="page page-narrow">
      <section class="verdict verdict-${v.kind}" aria-live="polite">
        <h1>${v.kind === 'owned' ? icons.check : v.kind === 'wish' ? icons.star : ''}${esc(v.title)}</h1>
        <p>${esc(v.body)}</p>
      </section>

      <div class="scan-compare">
        <figure><div class="photo-well"><img src="${scan.url}" alt="Your photo"></div><figcaption>Your photo</figcaption></figure>
        ${compareWith ? `<figure><div class="photo-well"><img src="${esc(compareWith)}" alt=""></div><figcaption>${esc(v.item.name)}</figcaption></figure>`
          : v.char ? `<figure><div class="photo-well">${carImageHTML(v.char)}</div><figcaption>${esc(v.char.name)}</figcaption></figure>` : ''}
      </div>
      ${v.char && r.reason && v.char.id === r.characterId ? `<p class="hint">${esc(r.reason)}</p>` : ''}

      ${v.kind === 'wish' ? `<button class="btn btn-green btn-big btn-block" id="scanGotIt">${icons.check}We got it! Mark as owned</button>` : ''}

      ${choices.length ? `
        <h2>Is it one of these?</h2>
        <div class="choice-list">${choices.map(c => `
          <button class="choice" data-choose="${esc(c.id)}"><span class="choice-img">${carImageHTML(c)}</span><span>${esc(c.name)}${c.number ? ` <small>#${esc(c.number)}</small>` : ''}</span></button>`).join('')}
        </div>` : ''}

      ${items.length && !(v.item && items.length === 1) ? `
        <h2>${esc(v.char.name)} models you’ve logged</h2>
        <ul class="mini-list">${items.map(i => `
          <li><span class="choice-img">${i.photo ? `<img src="${esc(i.photo)}" alt="" loading="lazy">` : ''}</span><span class="grow">${esc(i.name)}<small>${i.type === 'mini' ? 'Mini' : 'Large'}</small></span>${statusPill(isWish(i) ? 'wish' : 'owned')}</li>`).join('')}
        </ul>` : ''}

      ${v.item ? `<details class="panel"><summary>It’s a different version. Add it</summary>${addFormHTML(v.char)}</details>`
        : v.char || (v.kind === 'new') ? `<section class="panel">${addFormHTML(v.char)}</section>` : ''}

      <details class="panel" ${!v.char && v.kind === 'unsure' && !choices.length ? 'open' : ''}>
        <summary>${v.char ? `It isn’t ${esc(v.char.name)}` : 'It’s someone else'}</summary>
        <label class="field"><span>Pick the character</span>
          <select class="input" id="scanPick">
            <option value="">Choose…</option>
            ${getAllCharacters().sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${esc(c.id)}">${esc(c.name)}${c.number ? ` #${esc(c.number)}` : ''}</option>`).join('')}
          </select>
        </label>
        ${v.kind !== 'new' || v.char ? '<button class="btn btn-quiet" id="scanBrandNew">Add as a new character</button>' : ''}
      </details>

      <div class="actions actions-start">
        <button class="btn btn-gold" id="scanAgain">${icons.camera}Scan another</button>
        ${v.char ? `<a class="btn btn-quiet" href="#/bio/${esc(v.char.id)}">Open ${esc(v.char.name)}</a>` : ''}
      </div>
    </div>`;

  const choose = (id) => { scan.characterId = id; renderResult(appEl); scrollTo(0, 0); };
  appEl.querySelectorAll('[data-choose]').forEach(b => b.addEventListener('click', () => choose(b.dataset.choose)));
  appEl.querySelector('#scanPick').addEventListener('change', (e) => { if (e.target.value) choose(e.target.value); });
  appEl.querySelector('#scanBrandNew')?.addEventListener('click', () => {
    Object.assign(r, { characterId: '', alternativeIds: [], isCar: true, manual: false, confidence: 'medium' });
    choose('');
  });
  appEl.querySelector('#scanAgain').addEventListener('click', () => { reset(); renderStart(appEl); scrollTo(0, 0); });
  appEl.querySelector('#scanGotIt')?.addEventListener('click', () => {
    updateItemStatus(v.char.id, v.item.id, 'owned');
    toast(`${v.item.name} is now owned`, 'good');
    finish(v.char.id);
  });
  appEl.querySelector('#scanAdd')?.addEventListener('submit', (e) => { e.preventDefault(); save(e.target, v.char); });
}

function addFormHTML(char) {
  const r = scan.result;
  const same = !char || char.id === r.characterId;
  const model = (same && r.modelName) || char?.name || r.characterName;
  const radio = (name, value, label, on) => `<label class="seg"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''} required><span>${label}</span></label>`;
  return `
    <form id="scanAdd" class="stack">
      <h2>${char ? 'Add this model' : 'Add the character and this model'}</h2>
      ${char ? '' : `
        <label class="field"><span>Character name</span><input class="input" name="name" value="${esc(r.characterName)}" required></label>
        <div class="two">
          <label class="field"><span>Racing number</span><input class="input" name="number" inputmode="numeric" value="${esc(r.number)}"></label>
          <label class="field"><span>Sponsor</span><input class="input" name="sponsor" value="${esc(r.sponsor)}"></label>
        </div>
        <fieldset class="field"><legend>Appears in</legend><div class="chips">
          ${MOVIES.map(m => `<label class="check-chip"><input type="checkbox" name="movies" value="${m}" ${r.movies.includes(m) ? 'checked' : ''}><span>${m}</span></label>`).join('')}
        </div></fieldset>`}
      <label class="field"><span>Model name</span><input class="input" name="model" value="${esc(model)}" required></label>
      <fieldset class="field"><legend>Size</legend><div class="segs">${radio('size', 'large', 'Large', r.size === 'large')}${radio('size', 'mini', 'Mini', r.size === 'mini')}</div></fieldset>
      <fieldset class="field"><legend>Do you have it?</legend><div class="segs">${radio('status', 'owned', 'Owned', false)}${radio('status', 'unpurchased', 'Wishlist', false)}</div></fieldset>
      <button class="btn btn-red btn-big">${char ? 'Add model' : 'Add character'}</button>
    </form>`;
}

async function save(form, existing) {
  const data  = new FormData(form);
  const field = (k) => String(data.get(k) || '').trim();
  const button = form.querySelector('button.btn-red');
  if (button.disabled) return;

  let char = existing;
  if (!char) {
    const same = findSameCharacter(field('name'), field('number'));
    if (same && !confirm(`${same.name} is already in the database. Add this model to that character?`)) return;
    char = same || {
      id: slugify(field('name')) || `car-${Date.now()}`,
      name: field('name'), number: field('number'), sponsor: field('sponsor'), movies: data.getAll('movies'),
      bio: '', friends: [], quotes: [], color: scan.result.color, image: '', images: [], isCustom: true,
    };
  }

  button.disabled = true;
  const url = await uploadPhoto(scan.file, char.id);
  button.disabled = false;
  if (!url && !confirm('The photo didn’t upload. Save the car without it?')) return;

  if (url) char = { ...char, images: [...(char.images || []), url], profileImage: resolveImage(char) || url };
  saveCharacter(char);
  addCarItem(char.id, field('model'), field('size'), url || '', field('status'));
  toast(`${field('model')} added`, 'good');
  finish(char.id);
}

function finish(characterId) {
  reset();
  location.hash = `#/bio/${characterId}`;
}
