const handlers = {};
const scrollPositions = {};
let currentHash = '';

export function onRoute(path, fn) {
  handlers[path] = fn;
}

export function navigate(hash) {
  window.location.hash = hash;
}

export function currentRoute() { return currentHash; }

export function initRouter() {
  history.scrollRestoration = 'manual';
  window.addEventListener('hashchange', () => {
    scrollPositions[currentHash] = window.scrollY;
    // Entries we've shown before are marked, so going back returns to the same spot
    const returning = history.state?.seen;
    render();
    window.scrollTo(0, returning ? scrollPositions[currentHash] || 0 : 0);
  });
  render();
}

/** Draw the current view again after its data changed, without moving the page */
export function refresh() {
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

function render() {
  const raw   = window.location.hash.slice(1) || '/dashboard';
  const appEl = document.getElementById('app');
  const [, base, param] = raw.match(/^(\/[^/]*)(?:\/(.+))?$/) || [];
  const handler = handlers[param ? `${base}/:id` : base];
  if (!handler) { navigate('#/dashboard'); return; }

  currentHash = raw;
  history.replaceState({ seen: true }, '');
  updateNav(base);
  handler(appEl, param && decodeURIComponent(param));
}

function updateNav(base) {
  document.querySelectorAll('[data-route]').forEach(el => {
    const active = el.dataset.route === base;
    el.classList.toggle('active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}
