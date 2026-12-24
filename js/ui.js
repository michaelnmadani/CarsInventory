/** Shared UI helpers: escaping, icons, toasts, dialogs, photo upload, lightbox. */
import { resolveImage } from './store.js';
import { compressImage, blobExtension } from './imageUtils.js';
import { uploadImage } from './supabase.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ENTITIES[c]); }

// ── Icons ─────────────────────────────────────────────────────
const svg = (body, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  home:     svg('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),
  database: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  trophy:   svg('<path d="M7 4h10v5a5 5 0 01-10 0z"/><path d="M7 6H3c0 3 2 5 4 5M17 6h4c0 3-2 5-4 5M12 14v4M8 21h8M9 18h6"/>'),
  list:     svg('<path d="M9 6h12M9 12h12M9 18h12M3 6h2M3 12h2M3 18h2"/>'),
  plus:     svg('<path d="M12 5v14M5 12h14"/>'),
  camera:   svg('<path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/>'),
  upload:   svg('<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/>'),
  search:   svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/>'),
  logout:   svg('<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>'),
  back:     svg('<path d="M15 18l-6-6 6-6"/>'),
  chevron:  svg('<path d="M6 9l6 6 6-6"/>', 18),
  check:    svg('<path d="M5 13l4 4L19 7"/>', 18),
  star:     svg('<path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.2 6.4 20.2l1.2-6.2L3 9.6l6.3-.8z"/>', 18),
  close:    svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  expand:   svg('<path d="M7 13l5 5 5-5M7 6l5 5 5-5"/>'),
  collapse: svg('<path d="M17 11l-5-5-5 5M17 18l-5-5-5 5"/>'),
  bigTiles: svg('<rect x="3" y="3" width="18" height="7" rx="1"/><rect x="3" y="14" width="18" height="7" rx="1"/>'),
};

// ── Characters ────────────────────────────────────────────────
export const MOVIES = ['Cars', 'Cars 2', 'Cars 3', 'COTR'];
export const movieClass = (m) => `movie-${MOVIES.indexOf(m) + 1 || 4}`;

export function movieTagsHTML(movies) {
  return (movies || []).map(m => `<span class="movie-tag ${movieClass(m)}">${esc(m)}</span>`).join('');
}

/** Drawn car in the character's colour, for characters without a photo */
export function drawnCarHTML(char) {
  const color = /^#[0-9a-f]{3,8}$/i.test(char.color || '') ? char.color : '#c1272d';
  return `<svg class="drawn-car" viewBox="0 0 120 66" role="img" aria-label="No photo yet">
    <path d="M30 28C36 12 44 8 58 8h12c12 0 18 6 26 20z" fill="${color}" opacity=".8"/>
    <path d="M37 27c4-9 9-13 20-13h2v13zM63 14h7c8 0 12 5 17 13H63z" fill="#dcebf2"/>
    <path d="M6 44c0-11 7-17 20-17h70c12 0 18 6 18 15v5c0 3-2 5-5 5H11c-3 0-5-2-5-5z" fill="${color}"/>
    <circle cx="31" cy="52" r="11" fill="#1b1d22"/><circle cx="31" cy="52" r="5" fill="#c9ccd3"/>
    <circle cx="90" cy="52" r="11" fill="#1b1d22"/><circle cx="90" cy="52" r="5" fill="#c9ccd3"/>
    ${char.number ? `<text x="60" y="45" text-anchor="middle" font-size="15" font-weight="800" fill="#fff" stroke="#0006" stroke-width="2.5" paint-order="stroke">${esc(char.number)}</text>` : ''}
  </svg>`;
}

export function carImageHTML(char) {
  const src = resolveImage(char);
  return src
    ? `<img src="${esc(src)}" alt="${esc(char.name)}" loading="lazy" decoding="async">`
    : drawnCarHTML(char);
}

export const isWish = (item) => item.status === 'unpurchased';

export function statusPill(status) {
  if (status === 'owned') return `<span class="pill pill-owned">${icons.check}Owned</span>`;
  if (status === 'wish')  return `<span class="pill pill-wish">${icons.star}Wishlist</span>`;
  return '<span class="pill">Not logged</span>';
}

// ── Toast, spinner, dialog ────────────────────────────────────
let toastTimer;
export function toast(message, kind = 'info') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.className = `toast toast-${kind} show`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), kind === 'error' ? 6000 : 3000);
}

export function showSpinner(msg) {
  hideSpinner();
  const el = document.createElement('div');
  el.className = 'busy';
  el.id = 'busy';
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="spinner"></div><span>${esc(msg)}</span>`;
  document.body.appendChild(el);
}
export function hideSpinner() { document.getElementById('busy')?.remove(); }

/** Open a modal dialog. Closes on Escape, on the backdrop and on any [data-close]. */
export function openDialog(html, cls = '') {
  const dlg = document.createElement('dialog');
  dlg.className = `dialog ${cls}`;
  dlg.innerHTML = html;
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.showModal();
  return dlg;
}

// ── Photos ────────────────────────────────────────────────────
/** Buttons plus hidden inputs for "upload" and "camera". Wire with wirePhotoPicker(). */
export function photoPickerHTML({ upload = 'Upload', camera = 'Camera', cls = 'btn-quiet' } = {}) {
  return `<div class="photo-picker">
    <button type="button" class="btn ${cls}" data-pick="camera">${icons.camera}${esc(camera)}</button>
    <button type="button" class="btn ${cls}" data-pick="upload">${icons.upload}${esc(upload)}</button>
    <input type="file" accept="image/*" capture="environment" data-input="camera" hidden>
    <input type="file" accept="image/*" data-input="upload" hidden>
  </div>`;
}

export function wirePhotoPicker(root, onFile) {
  root.querySelectorAll('.photo-picker').forEach(picker => {
    picker.querySelectorAll('[data-pick]').forEach(btn => {
      const input = picker.querySelector(`[data-input="${btn.dataset.pick}"]`);
      btn.addEventListener('click', () => input.click());
      input.addEventListener('change', () => {
        const file = input.files[0];
        input.value = '';
        if (file) onFile(file);
      });
    });
  });
}

/** Compress and upload a photo. Returns its URL, or null after telling the user it failed. */
export async function uploadPhoto(file, characterId) {
  showSpinner('Saving photo…');
  try {
    const blob = await compressImage(file, 600, 0.55);
    const url  = await uploadImage(characterId, blob, blobExtension(blob));
    if (!url) throw new Error('Upload failed');
    return url;
  } catch (err) {
    console.error('Photo upload error:', err);
    toast('The photo didn’t upload. Check your connection and try again.', 'error');
    return null;
  } finally {
    hideSpinner();
  }
}

export function openLightbox(images, start = 0) {
  let index = start;
  const many = images.length > 1;
  const dlg = openDialog(`
    <button class="icon-btn lightbox-close" data-close aria-label="Close">${icons.close}</button>
    <img class="lightbox-img" alt="">
    ${many ? `<div class="lightbox-nav">
      <button class="icon-btn" data-step="-1" aria-label="Previous photo">${icons.back}</button>
      <span class="lightbox-count"></span>
      <button class="icon-btn flip" data-step="1" aria-label="Next photo">${icons.back}</button>
    </div>` : ''}`, 'lightbox');
  const show = (i) => {
    index = (i + images.length) % images.length;
    dlg.querySelector('.lightbox-img').src = images[index];
    if (many) dlg.querySelector('.lightbox-count').textContent = `${index + 1} of ${images.length}`;
  };
  dlg.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => show(index + Number(b.dataset.step))));
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft')  show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  });
  show(start);
}
