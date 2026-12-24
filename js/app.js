import { isLoggedIn, getAuth, clearAuth } from './auth.js';
import { onRoute, initRouter, navigate, refresh, currentRoute } from './router.js';
import { getAllCharacters, getCharacter, saveCharacter, deleteCharacter, slugify, resolveImage, resolveGallery, findSameCharacter } from './store.js';
import { searchCars } from './search.js';
import { getCarCount, getCarItems, addCarItem, removeCarItem, updateItemPhoto, updateItemStatus, getStats, getAllItems } from './tracker.js';
import { compressImage } from './imageUtils.js';
import { listImages, deleteImage as deleteRemoteImage, isSupabaseReady, listAllImages, uploadToPath } from './supabase.js';
import { initSync } from './sync.js';
import { renderScan } from './scan.js';
import { esc, icons, MOVIES, movieClass, movieTagsHTML, carImageHTML, isWish, statusPill, toast, showSpinner, hideSpinner, openDialog, photoPickerHTML, wirePhotoPicker, uploadPhoto, openLightbox } from './ui.js';

// ── Auth guard ────────────────────────────────────────────────
if (!isLoggedIn()) { window.location.href = 'index.html'; }

// ── Navigation ────────────────────────────────────────────────
const link = (route, icon, label, cls = '') =>
  `<a class="nav-link ${cls}" href="#${route}" data-route="${route}">${icon}<span>${label}</span></a>`;

function renderNavigation() {
  document.getElementById('navbar').innerHTML = `
    <a class="brand" href="#/dashboard"><img src="favicon.svg" alt="" width="34" height="34"><span>Cars Tracker</span></a>
    <nav class="top-nav" aria-label="Main">
      ${link('/dashboard', '', 'Dashboard')}
      ${link('/database', '', 'Database')}
      ${link('/collection', '', 'Collection')}
      ${link('/mycars', '', 'All Cars')}
      ${link('/add', '', 'Add')}
      ${link('/scan', icons.camera, 'Scan a car', 'nav-scan')}
    </nav>
    <a class="icon-btn only-mobile" href="#/add" aria-label="Add a character">${icons.plus}</a>
    <button class="icon-btn" id="logoutBtn" aria-label="Log out" title="Log out">${icons.logout}</button>`;

  document.getElementById('tabbar').innerHTML =
    link('/dashboard', icons.home, 'Home') +
    link('/database', icons.database, 'Database') +
    link('/scan', icons.camera, 'Scan', 'tab-scan') +
    link('/collection', icons.trophy, 'Collection') +
    link('/mycars', icons.list, 'All Cars');

  document.getElementById('logoutBtn').addEventListener('click', () => {
    clearAuth();
    window.location.href = 'index.html';
  });
}

// ── Helpers ───────────────────────────────────────────────────
function sortCars(cars) {
  const num = (c) => parseInt(c.number) || 99999;
  return [...cars].sort((a, b) => num(a) - num(b) || a.name.localeCompare(b.name));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const emptyHTML = (title, body) => `<div class="empty">${icons.search}<h2>${title}</h2><p>${body}</p></div>`;

function debounced(fn, ms = 180) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

/** Add an uploaded photo to a character's gallery */
function addToGallery(characterId, url) {
  const char = getCharacter(characterId);
  if (!char || char.images.includes(url)) return;
  saveCharacter({ ...char, images: [...char.images, url] });
}

// ── Add a die-cast ────────────────────────────────────────────
function openAddItem(charId, type) {
  let file = null;
  const seg = (name, value, label, on) =>
    `<label class="seg"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
  const dlg = openDialog(`
    <form class="stack">
      <h2>Add a model</h2>
      <label class="field"><span>Model name</span><input class="input" name="name" placeholder="e.g. Birthday McQueen" required autofocus></label>
      <fieldset class="field"><legend>Size</legend><div class="segs">${seg('type', 'large', 'Large', type === 'large')}${seg('type', 'mini', 'Mini', type === 'mini')}</div></fieldset>
      <fieldset class="field"><legend>Do you have it?</legend><div class="segs">${seg('status', 'owned', 'Owned', true)}${seg('status', 'unpurchased', 'Wishlist', false)}</div></fieldset>
      <div class="field"><span>Photo</span>
        <img class="form-preview" id="itemPreview" alt="Chosen photo" hidden>
        ${photoPickerHTML()}
      </div>
      <div class="actions"><button type="button" class="btn btn-quiet" data-close>Cancel</button><button class="btn btn-red" id="itemSave">Add model</button></div>
    </form>`);

  wirePhotoPicker(dlg, (f) => {
    file = f;
    const img = dlg.querySelector('#itemPreview');
    img.src = URL.createObjectURL(f);
    img.hidden = false;
  });

  dlg.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    const name = data.get('name').trim();
    if (!name) return;
    const button = dlg.querySelector('#itemSave');
    if (button.disabled) return;

    let url = '';
    if (file) {
      button.disabled = true;
      url = await uploadPhoto(file, charId);
      button.disabled = false;
      if (!url) return;   // the toast explains; the form stays open to try again
      addToGallery(charId, url);
    }
    addCarItem(charId, name, data.get('type'), url, data.get('status'));
    dlg.close();
    toast(`${name} added`, 'good');
    refresh();
  });
}

// ── Dashboard ─────────────────────────────────────────────────
function renderDashboard(appEl) {
  const chars = getAllCharacters();
  const stats = getStats(chars);

  appEl.innerHTML = `
    <div class="page">
      <header class="page-head"><h1>Hi ${esc(getAuth()?.username || 'Racer')}!</h1></header>

      <section class="hero">
        <div>
          <h2>Do we have this one?</h2>
          <p>Take a photo of a car to find out, or type its name.</p>
        </div>
        <a class="btn btn-gold btn-big" href="#/scan">${icons.camera}Scan a car</a>
        <form class="search" id="homeSearch" role="search">
          ${icons.search}<input class="input" type="search" name="q" placeholder="Name or number" aria-label="Name or number" enterkeyhint="search">
          <button class="btn btn-quiet">Search</button>
        </form>
      </section>

      <section class="panel progress">
        <div class="progress-top"><h2>${stats.uniqueOwned} of ${stats.total} characters collected</h2><strong>${stats.pct}%</strong></div>
        <div class="track" role="progressbar" aria-label="Characters collected" aria-valuenow="${stats.pct}" aria-valuemin="0" aria-valuemax="100"><div class="track-fill" style="width:${stats.pct}%"></div></div>
      </section>

      <div class="stats">
        <a class="stat" href="#/mycars" data-show="owned large"><strong>${stats.totalLarge}</strong><span>Large owned</span></a>
        <a class="stat" href="#/mycars" data-show="owned mini"><strong>${stats.totalMini}</strong><span>Mini owned</span></a>
        <a class="stat stat-wish" href="#/mycars" data-show="wishlist all"><strong>${stats.totalWish}</strong><span>On the wishlist</span></a>
      </div>

      <details class="tools">
        <summary>Photo storage</summary>
        <p>New photos are already made smaller when you add them. This does the same for older ones.</p>
        <button class="btn btn-quiet" id="compressAllBtn">Compress old photos</button>
        <p id="compressStatus" role="status"></p>
      </details>
    </div>`;

  appEl.querySelector('#homeSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    dbQuery = new FormData(e.target).get('q');
    dbMovie = '';
    navigate('#/database');
  });
  appEl.querySelectorAll('[data-show]').forEach(el => el.addEventListener('click', () => {
    [acStatus, acType] = el.dataset.show.split(' ');
    acSearch = '';
  }));
  appEl.querySelector('#compressAllBtn').addEventListener('click', compressAllImages);
}

async function compressAllImages() {
  const statusEl = document.getElementById('compressStatus');
  const btn      = document.getElementById('compressAllBtn');
  if (!confirm('Compress all stored photos? Keep this page open until it finishes.')) return;

  btn.disabled = true;
  statusEl.textContent = 'Finding photos…';
  let done = 0, skipped = 0, failed = 0;
  try {
    const files = await listAllImages();
    for (const file of files) {
      try {
        const resp = await fetch(file.url);
        if (!resp.ok) throw new Error(`download failed (${resp.status})`);
        const original = await resp.blob();
        if (original.type && !original.type.startsWith('image/')) { skipped++; continue; }
        const smaller = await compressImage(new Blob([original], { type: original.type || 'image/jpeg' }), 600, 0.55);
        if (smaller.size >= original.size) skipped++;
        else if (await uploadToPath(file.path, smaller)) done++;
        else failed++;
      } catch (err) {
        console.error(`Failed to compress ${file.path}:`, err);
        failed++;
      }
      statusEl.textContent = `${done + skipped + failed} of ${files.length} checked`;
    }
    statusEl.textContent = `Finished: ${done} compressed, ${skipped} already small, ${failed} failed.`;
  } catch (err) {
    statusEl.textContent = `Couldn’t finish: ${err.message}`;
  }
  btn.disabled = false;
}

// ── Database ──────────────────────────────────────────────────
let dbQuery = '';
let dbMovie = '';

function renderDatabase(appEl) {
  appEl.innerHTML = `
    <div class="page">
      <header class="page-head"><h1>Database</h1><p id="dbCount" role="status"></p></header>
      <div class="toolbar">
        <div class="search">${icons.search}<input class="input" id="dbSearch" type="search" placeholder="Name, number or sponsor" aria-label="Search characters" value="${esc(dbQuery)}"></div>
        <div class="chips" id="dbMovies" role="group" aria-label="Movie">
          ${['', ...MOVIES].map(m => `<button class="chip" data-movie="${m}" aria-pressed="${m === dbMovie}">${m || 'All'}</button>`).join('')}
        </div>
      </div>
      <div id="dbGrid"></div>
    </div>`;

  const update = () => updateDatabaseGrid(appEl);
  const onSearch = debounced(update);
  appEl.querySelector('#dbSearch').addEventListener('input', (e) => { dbQuery = e.target.value; onSearch(); });
  appEl.querySelector('#dbMovies').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-movie]');
    if (!chip) return;
    dbMovie = chip.dataset.movie;
    appEl.querySelectorAll('[data-movie]').forEach(c => c.setAttribute('aria-pressed', c === chip));
    update();
  });
  update();
}

function updateDatabaseGrid(appEl) {
  const grid = appEl.querySelector('#dbGrid');
  if (!grid) return;
  const all   = getAllCharacters();
  const found = searchCars(all, dbQuery, dbMovie);
  appEl.querySelector('#dbCount').textContent =
    found.length === all.length ? plural(all.length, 'character') : `${found.length} of ${plural(all.length, 'character')}`;

  grid.innerHTML = found.length ? `<div class="cars-grid">${found.map(car => {
    const n = getCarCount(car.id);
    return `
      <a class="car-card ${n.large + n.mini ? 'is-owned' : ''}" href="#/bio/${esc(car.id)}">
        <div class="photo-well">${carImageHTML(car)}${car.number ? `<span class="number-tag">#${esc(car.number)}</span>` : ''}</div>
        <div class="car-card-body">
          <h2>${esc(car.name)}</h2>
          ${car.sponsor ? `<p>${esc(car.sponsor)}</p>` : ''}
          <div class="movie-tags">${movieTagsHTML(car.movies)}</div>
        </div>
        <div class="car-card-count"><span class="${n.large ? 'on' : ''}">L: ${n.large}</span><span class="${n.mini ? 'on' : ''}">M: ${n.mini}</span></div>
      </a>`;
  }).join('')}</div>` : emptyHTML('No cars found', 'Try a different search or movie.');
}

// ── Character profile ─────────────────────────────────────────
function renderBio(appEl, id) {
  const char = getCharacter(id);
  if (!char) { navigate('#/database'); return; }
  const gallery = resolveGallery(char);
  drawBio(appEl, char, gallery);

  // Photos that are in storage but not in the character's record yet
  if (!isSupabaseReady()) return;
  const route = currentRoute();
  listImages(id).then(urls => {
    const extra = urls.filter(u => !gallery.includes(u));
    if (extra.length && currentRoute() === route) drawGallery(appEl, id, [...gallery, ...extra]);
  }).catch(err => console.warn('Could not fetch remote gallery:', err));
}

function modelRowHTML(item) {
  const wish = isWish(item);
  return `
    <li class="model ${wish ? 'is-wish' : 'is-owned'}" data-item="${esc(item.id)}">
      <button class="model-photo" data-act="photo" aria-label="${item.photo ? 'Change' : 'Add'} photo of ${esc(item.name)}">
        ${item.photo ? `<img src="${esc(item.photo)}" alt="" loading="lazy" decoding="async">` : icons.camera}
      </button>
      <div class="model-name"><strong>${esc(item.name)}</strong>${statusPill(wish ? 'wish' : 'owned')}</div>
      <button class="btn ${wish ? 'btn-green' : 'btn-quiet'} btn-small" data-act="status">${wish ? 'We got it' : 'Move to wishlist'}</button>
      <button class="icon-btn" data-act="remove" aria-label="Remove ${esc(item.name)}">${icons.close}</button>
    </li>`;
}

function modelGroupHTML(title, type, items) {
  const wish = items.filter(isWish).length;
  return `
    <div class="model-group">
      <div class="model-group-head">
        <h3>${title}</h3><span>${items.length - wish} owned${wish ? `, ${wish} wishlist` : ''}</span>
        <button class="btn btn-quiet btn-small" data-add="${type}">${icons.plus}Add ${type}</button>
      </div>
      ${items.length ? `<ul class="models">${items.map(modelRowHTML).join('')}</ul>` : ''}
    </div>`;
}

function drawBio(appEl, char, gallery) {
  const all   = getAllCharacters();
  const items = getCarItems(char.id);
  const id    = char.id;

  appEl.innerHTML = `
    <div class="page page-mid">
      <a class="back" href="#/database">${icons.back}Database</a>

      <header class="bio-head">
        <div class="photo-well bio-photo">${carImageHTML(char)}</div>
        <div>
          ${char.number ? `<span class="bio-number">#${esc(char.number)}</span>` : ''}
          <h1>${esc(char.name)}</h1>
          ${char.sponsor ? `<p>${esc(char.sponsor)}</p>` : ''}
          <div class="chips" role="group" aria-label="Appears in">
            ${MOVIES.map(m => `<button class="chip ${movieClass(m)}" data-movie="${m}" aria-pressed="${char.movies.includes(m)}">${m}</button>`).join('')}
          </div>
        </div>
      </header>

      <section class="panel" id="models">
        <h2>My models</h2>
        ${modelGroupHTML('Large', 'large', items.filter(i => i.type !== 'mini'))}
        ${modelGroupHTML('Mini', 'mini', items.filter(i => i.type === 'mini'))}
      </section>

      <section class="panel" id="gallery"></section>

      ${char.bio ? `<section class="panel"><h2>Background</h2><p>${esc(char.bio)}</p></section>` : ''}

      ${char.friends?.length ? `<section class="panel"><h2>Friends</h2><div class="chips">
        ${char.friends.map(f => {
          const friend = all.find(c => c.name === f);
          return friend ? `<a class="chip" href="#/bio/${esc(friend.id)}">${esc(f)}</a>` : `<span class="chip chip-plain">${esc(f)}</span>`;
        }).join('')}</div></section>` : ''}

      ${char.quotes?.length ? `<section class="panel"><h2>Famous lines</h2>${char.quotes.map(q => `<blockquote>${esc(q)}</blockquote>`).join('')}</section>` : ''}

      <div class="actions actions-start">
        <a class="btn btn-quiet" href="#/edit/${esc(id)}">Edit character</a>
        ${char.isCustom ? '<button class="btn btn-danger" id="deleteChar">Delete character</button>' : ''}
      </div>
    </div>`;

  drawGallery(appEl, id, gallery);

  appEl.querySelectorAll('.bio-head [data-movie]').forEach(btn => btn.addEventListener('click', () => {
    const c  = getCharacter(id);
    const on = !c.movies.includes(btn.dataset.movie);
    saveCharacter({ ...c, movies: on ? [...c.movies, btn.dataset.movie] : c.movies.filter(m => m !== btn.dataset.movie) });
    btn.setAttribute('aria-pressed', on);
  }));

  appEl.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => openAddItem(id, b.dataset.add)));

  appEl.querySelector('#models').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const item = getCarItems(id).find(i => i.id === e.target.closest('[data-item]').dataset.item);
    if (!item) return;
    if (act === 'photo') changeItemPhoto(id, item);
    if (act === 'status') {
      updateItemStatus(id, item.id, isWish(item) ? 'owned' : 'unpurchased');
      refresh();
    }
    if (act === 'remove' && confirm(`Remove ${item.name}?`)) {
      removeCarItem(id, item.id);
      refresh();
    }
  });

  appEl.querySelector('#deleteChar')?.addEventListener('click', () => {
    const count = getCarItems(id).length;
    if (!confirm(`Delete ${char.name}${count ? ` and the ${plural(count, 'model')} logged for it` : ''}? This can’t be undone.`)) return;
    deleteCharacter(id);
    navigate('#/database');
  });
}

function changeItemPhoto(charId, item) {
  const dlg = openDialog(`
    <div class="stack">
      <h2>${esc(item.name)}</h2>
      ${item.photo ? `<img class="form-preview" src="${esc(item.photo)}" alt="${esc(item.name)}">` : ''}
      ${photoPickerHTML(item.photo ? { camera: 'Take a new photo', upload: 'Choose a new photo' } : { camera: 'Take photo', upload: 'Choose photo' })}
      <div class="actions"><button class="btn btn-quiet" data-close>Close</button></div>
    </div>`);
  wirePhotoPicker(dlg, async (file) => {
    dlg.close();
    const url = await uploadPhoto(file, charId);
    if (!url) return;
    updateItemPhoto(charId, item.id, url);
    addToGallery(charId, url);
    refresh();
  });
}

function drawGallery(appEl, id, urls) {
  const el = appEl.querySelector('#gallery');
  if (!el) return;
  const profile = resolveImage(getCharacter(id));
  el.innerHTML = `
    <h2>Photos</h2>
    ${urls.length ? `<div class="gallery">${urls.map((url, i) => `
      <figure class="${url === profile ? 'is-profile' : ''}">
        <button class="gallery-open" data-open="${i}" aria-label="Open photo ${i + 1}"><img src="${esc(url)}" alt="" loading="lazy"></button>
        <figcaption>
          ${url === profile ? '<span>Profile photo</span>' : `<button class="link-btn" data-profile="${i}">Use as profile</button>`}
          <button class="icon-btn" data-delete="${i}" aria-label="Delete photo ${i + 1}">${icons.close}</button>
        </figcaption>
      </figure>`).join('')}</div>` : '<p class="hint">No photos yet.</p>'}
    ${photoPickerHTML({ camera: 'Take photo', upload: 'Upload photo' })}`;

  wirePhotoPicker(el, async (file) => {
    const url = await uploadPhoto(file, id);
    if (!url) return;
    addToGallery(id, url);
    refresh();
  });
  el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openLightbox(urls, Number(b.dataset.open))));
  el.querySelectorAll('[data-profile]').forEach(b => b.addEventListener('click', () => {
    saveCharacter({ ...getCharacter(id), profileImage: urls[b.dataset.profile] });
    refresh();
  }));
  el.querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', async () => {
    const url  = urls[b.dataset.delete];
    const used = getCarItems(id).filter(i => i.photo === url);
    if (!confirm(used.length ? `Delete this photo? It’s also the photo for ${used.map(i => i.name).join(', ')}.` : 'Delete this photo?')) return;
    showSpinner('Deleting…');
    await deleteRemoteImage(url);
    const c = getCharacter(id);
    saveCharacter({
      ...c,
      images: c.images.filter(u => u !== url),
      profileImage: c.profileImage === url ? '' : c.profileImage,
      image: c.image === url ? '' : c.image,
    });
    used.forEach(i => updateItemPhoto(id, i.id, ''));
    hideSpinner();
    refresh();
  }));
}

// ── Collection ────────────────────────────────────────────────
let collShowAll = true;

function renderCollection(appEl) {
  const chars = sortCars(getAllCharacters());
  const stats = getStats(chars);
  const cards = chars.map(car => ({ car, n: getCarCount(car.id) }))
    .filter(({ n }) => collShowAll || n.large + n.mini > 0);

  appEl.innerHTML = `
    <div class="page">
      <header class="page-head"><h1>Collection</h1>
        <p>${stats.uniqueOwned} of ${stats.total} characters, ${stats.totalLarge} large and ${stats.totalMini} mini</p></header>
      <div class="toolbar"><div class="chips" role="group" aria-label="Show">
        <button class="chip" data-all="1" aria-pressed="${collShowAll}">Everyone</button>
        <button class="chip" data-all="" aria-pressed="${!collShowAll}">Owned only</button>
      </div></div>
      ${cards.length ? `<div class="collection-grid">${cards.map(({ car, n }) => `
        <a class="collection-card ${n.large + n.mini ? 'owned' : ''}" href="#/bio/${esc(car.id)}">
          <span class="choice-img">${carImageHTML(car)}</span>
          <span class="grow"><strong>${esc(car.name)}</strong><small>${[car.number && `#${car.number}`, car.sponsor].filter(Boolean).map(esc).join(', ')}</small></span>
          <span class="count ${n.large ? 'on' : ''}" title="Large">${n.large}L</span>
          <span class="count ${n.mini ? 'on' : ''}" title="Mini">${n.mini}M</span>
        </a>`).join('')}</div>` : emptyHTML('Nothing owned yet', 'Scan a car or add a model from a character’s page.')}
    </div>`;

  appEl.querySelectorAll('[data-all]').forEach(b => b.addEventListener('click', () => {
    collShowAll = !!b.dataset.all;
    refresh();
  }));
}

// ── Add / edit a character ────────────────────────────────────
function renderAddEdit(appEl, editId) {
  const char = editId ? getCharacter(editId) : null;
  if (editId && !char) { navigate('#/database'); return; }
  const f    = char || { name: '', movies: [], color: '#c1272d' };
  const back = char ? `#/bio/${esc(editId)}` : '#/database';
  const img  = char && resolveImage(char);
  let file   = null;

  appEl.innerHTML = `
    <div class="page page-narrow">
      <a class="back" href="${back}">${icons.back}${char ? esc(char.name) : 'Database'}</a>
      <header class="page-head"><h1>${char ? 'Edit character' : 'Add a character'}</h1>
        ${char ? '' : '<p>Have the car with you? <a href="#/scan">Scan it</a> and the details fill in for you.</p>'}</header>
      <form class="panel stack" id="charForm">
        <label class="field"><span>Name</span><input class="input" name="name" value="${esc(f.name)}" placeholder="e.g. Lightning McQueen" required></label>
        <div class="two">
          <label class="field"><span>Racing number</span><input class="input" name="number" value="${esc(f.number)}" placeholder="e.g. 95"></label>
          <label class="field"><span>Sponsor or team</span><input class="input" name="sponsor" value="${esc(f.sponsor)}" placeholder="e.g. Rust-eze"></label>
        </div>
        <fieldset class="field"><legend>Appears in</legend><div class="chips">
          ${MOVIES.map(m => `<label class="check-chip"><input type="checkbox" name="movies" value="${m}" ${f.movies.includes(m) ? 'checked' : ''}><span>${m}</span></label>`).join('')}
        </div></fieldset>
        <div class="field"><span>Photo</span>
          <img class="form-preview" id="charPreview" alt="Character photo" ${img ? `src="${esc(img)}"` : 'hidden'}>
          ${photoPickerHTML({ camera: 'Take photo', upload: 'Choose photo' })}
        </div>
        <label class="field"><span>Background</span><textarea class="input" name="bio" rows="4">${esc(f.bio)}</textarea></label>
        <label class="field"><span>Friends <small>separated by commas</small></span><input class="input" name="friends" value="${esc((f.friends || []).join(', '))}"></label>
        <label class="field"><span>Famous lines <small>one per line</small></span><textarea class="input" name="quotes" rows="3">${esc((f.quotes || []).join('\n'))}</textarea></label>
        <label class="field field-color"><span>Car colour</span><input type="color" name="color" value="${esc(f.color || '#c1272d')}"></label>
        <div class="actions"><a class="btn btn-quiet" href="${back}">Cancel</a><button class="btn btn-red" id="charSave">${char ? 'Save changes' : 'Add character'}</button></div>
      </form>
    </div>`;

  wirePhotoPicker(appEl, (picked) => {
    file = picked;
    const preview = appEl.querySelector('#charPreview');
    preview.src = URL.createObjectURL(picked);
    preview.hidden = false;
  });

  appEl.querySelector('#charForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data  = new FormData(e.target);
    const field = (k) => data.get(k).trim();
    const button = appEl.querySelector('#charSave');
    if (!field('name') || button.disabled) return;

    const same = findSameCharacter(field('name'), field('number'));
    if (same && same.id !== editId) {
      openDialog(`<div class="stack"><h2>Already in the database</h2>
        <p>${esc(same.name)}${same.number ? ` #${esc(same.number)}` : ''} is there already. If this is a different character, give it a different name or number.</p>
        <div class="actions"><button class="btn btn-quiet" data-close>Keep editing</button><a class="btn btn-red" data-close href="#/bio/${esc(same.id)}">Open ${esc(same.name)}</a></div></div>`);
      return;
    }

    const id     = editId || slugify(field('name')) || `car-${Date.now()}`;
    const images = [...(char?.images || [])];
    let profileImage = char?.profileImage || '';
    if (file) {
      button.disabled = true;
      const url = await uploadPhoto(file, id);
      button.disabled = false;
      if (!url) return;
      images.push(url);
      profileImage = url;
    }

    saveCharacter({
      ...char, id, images, profileImage,
      name: field('name'), number: field('number'), sponsor: field('sponsor'), bio: field('bio'), color: data.get('color'),
      movies: data.getAll('movies'),
      friends: field('friends').split(',').map(s => s.trim()).filter(Boolean),
      quotes: field('quotes').split('\n').map(s => s.trim()).filter(Boolean),
      image: char?.image || '',
      isCustom: char ? !!char.isCustom : true,
    });
    toast(char ? 'Changes saved' : `${field('name')} added`, 'good');
    navigate(`#/bio/${id}`);
  });
}

// ── All Cars ──────────────────────────────────────────────────
let acStatus = 'all';      // all | owned | wishlist
let acType   = 'all';      // all | large | mini
let acSearch = '';
let acSmall  = true;
const acOpen = new Set();  // character ids that are expanded

function renderMyCars(appEl) {
  const option = (value, label, current) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;
  appEl.innerHTML = `
    <div class="page">
      <header class="page-head"><h1>All Cars</h1><p id="acTotals"></p></header>
      <div class="toolbar">
        <div class="search">${icons.search}<input class="input" id="acSearch" type="search" placeholder="Search" aria-label="Search cars" value="${esc(acSearch)}"></div>
        <select class="input" id="acStatus" aria-label="Status">${option('all', 'All status', acStatus)}${option('owned', 'Owned', acStatus)}${option('wishlist', 'Wishlist', acStatus)}</select>
        <select class="input" id="acType" aria-label="Size">${option('all', 'All sizes', acType)}${option('large', 'Large', acType)}${option('mini', 'Mini', acType)}</select>
        <div class="tool-group">
          <button class="icon-btn" id="acSize"></button>
          <button class="icon-btn" id="acExpand" aria-label="Expand all" title="Expand all">${icons.expand}</button>
          <button class="icon-btn" id="acCollapse" aria-label="Collapse all" title="Collapse all">${icons.collapse}</button>
        </div>
      </div>
      <p class="hint" id="acCount" role="status"></p>
      <div id="acList"></div>
    </div>`;

  const update = () => updateMyCars(appEl);
  const onSearch = debounced(update);
  appEl.querySelector('#acSearch').addEventListener('input', (e) => { acSearch = e.target.value; onSearch(); });
  appEl.querySelector('#acStatus').addEventListener('change', (e) => { acStatus = e.target.value; update(); });
  appEl.querySelector('#acType').addEventListener('change', (e) => { acType = e.target.value; update(); });
  appEl.querySelector('#acSize').addEventListener('click', () => { acSmall = !acSmall; update(); });
  appEl.querySelector('#acExpand').addEventListener('click', () => {
    appEl.querySelectorAll('[data-group]').forEach(g => acOpen.add(g.dataset.group));
    update();
  });
  appEl.querySelector('#acCollapse').addEventListener('click', () => { acOpen.clear(); update(); });
  appEl.querySelector('#acList').addEventListener('click', (e) => {
    if (e.target.closest('a')) return;               // photos open the character
    const head = e.target.closest('.group-head');
    if (!head) return;
    const group = head.closest('[data-group]');
    const open  = group.classList.toggle('open');
    head.querySelector('.group-toggle').setAttribute('aria-expanded', open);
    acOpen[open ? 'add' : 'delete'](group.dataset.group);
  });
  update();
}

function updateMyCars(appEl) {
  const list = appEl.querySelector('#acList');
  if (!list) return;
  const chars = new Map(getAllCharacters().map(c => [c.id, c]));
  const all   = getAllItems().filter(i => chars.has(i.carId));
  const q     = acSearch.trim().toLowerCase();
  const items = all.filter(i =>
    (acStatus === 'all' || isWish(i) === (acStatus === 'wishlist')) &&
    (acType === 'all' || i.type === acType) &&
    (!q || i.name.toLowerCase().includes(q) || chars.get(i.carId).name.toLowerCase().includes(q)));

  const groups = [...new Set(items.map(i => i.carId))].map(id => ({
    char: chars.get(id),
    items: items.filter(i => i.carId === id).sort((a, b) =>
      isWish(a) - isWish(b) || a.type.localeCompare(b.type) || a.name.localeCompare(b.name)),
  })).sort((a, b) => a.char.name.localeCompare(b.char.name));

  const wishTotal = all.filter(isWish).length;
  appEl.querySelector('#acTotals').textContent = `${all.length} cars: ${all.length - wishTotal} owned, ${wishTotal} on the wishlist`;
  appEl.querySelector('#acCount').textContent  = items.length === all.length ? '' : `Showing ${plural(items.length, 'car')}`;
  const size = appEl.querySelector('#acSize');
  size.innerHTML = acSmall ? icons.bigTiles : icons.database;
  size.title = acSmall ? 'Large tiles' : 'Small tiles';
  size.setAttribute('aria-label', size.title);

  list.innerHTML = groups.length ? `<div class="groups">${groups.map(({ char, items }) => {
    const wish  = items.filter(isWish).length;
    const owned = items.length - wish;
    const open  = acOpen.has(char.id);
    const href  = `#/bio/${esc(char.id)}`;
    return `
      <section class="group ${open ? 'open' : ''}" data-group="${esc(char.id)}">
        <div class="group-head">
          <a class="choice-img" href="${href}" aria-label="Open ${esc(char.name)}">${carImageHTML(char)}</a>
          <button class="group-toggle" aria-expanded="${open}"><span>${esc(char.name)}</span></button>
          ${owned ? `<span class="dot dot-owned" title="${owned} owned">${owned}</span>` : ''}
          ${wish ? `<span class="dot dot-wish" title="${wish} on the wishlist">${wish}</span>` : ''}
          ${icons.chevron}
        </div>
        <div class="tiles ${acSmall ? 'tiles-small' : ''}">${items.map(i => `
          <a class="tile ${isWish(i) ? 'tile-wish' : ''}" href="${href}" title="${esc(i.name)}" aria-label="${esc(i.name)}, ${isWish(i) ? 'wishlist' : 'owned'}, ${i.type}">
            <span class="tile-photo">${i.photo ? `<img src="${esc(i.photo)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(i.name)}</span>`}</span>
            <span class="tile-info"><strong>${esc(i.name)}</strong><small>${i.type === 'mini' ? 'Mini' : 'Large'}, ${isWish(i) ? 'wishlist' : 'owned'}</small></span>
          </a>`).join('')}</div>
      </section>`;
  }).join('')}</div>` : emptyHTML('No die-casts here', all.length ? 'Try a different search or filter.' : 'Scan a car, or add a model from a character’s page.');
}

// ── Routes and start-up ───────────────────────────────────────
onRoute('/dashboard',  renderDashboard);
onRoute('/database',   renderDatabase);
onRoute('/bio/:id',    renderBio);
onRoute('/collection', renderCollection);
onRoute('/mycars',     renderMyCars);
onRoute('/scan',       renderScan);
onRoute('/add',        (appEl) => renderAddEdit(appEl, null));
onRoute('/edit/:id',   renderAddEdit);

// A photo that no longer exists leaves an empty frame, not a broken-image icon
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('broken'); }, true);

window.addEventListener('cars:sync-failed', () =>
  toast('Saved on this device, but not to the cloud. Check your connection.', 'error'));

renderNavigation();
initSync().then((loaded) => {
  initRouter();
  if (!loaded) toast('Couldn’t load the latest list. Showing the copy saved on this device.', 'error');
});
