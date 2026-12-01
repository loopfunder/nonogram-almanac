import { handle, project, validId } from './live-book.js';

// Each folio occupies one square on a six-column sheet, independent of screen width.
const clamp = n => Math.max(0, Math.min(0.999, n));
export function sheetPoint(slot, x = 0.5, y = 0.5) {
  const index = Number(slot.slice(1)) - 1;
  return { slot, x: index % 6 + clamp(x), y: Math.floor(index / 6) + clamp(y) };
}

export function visitors(state) {
  if (!state?.enabled || !Array.isArray(state.visitors)) return null;
  const peers = [];
  for (const row of state.visitors.slice(0, 100)) {
    if (!Number.isFinite(row?.x) || !Number.isFinite(row.y) || (state.selfKey && row.key === state.selfKey)) continue;
    const slot = validId(row.slot) ? row.slot : 'n' + String(Math.floor(row.y) * 6 + Math.floor(row.x) + 1).padStart(3, '0');
    if (!validId(slot)) continue;
    const origin = sheetPoint(slot, 0, 0);
    peers.push({ slot, x: clamp(row.x - origin.x), y: clamp(row.y - origin.y), name: handle(row.handle) || 'a visitor' });
    if (peers.length === 50) break;
  }
  const count = Number.isSafeInteger(state.count) && state.count >= 0 ? state.count : peers.length;
  return { peers, count };
}

export function presenceController(onChange, load = () => import('https://loopfunder.com/js/world-presence.js')) {
  let enabled = false, generation = 0, api, queue = Promise.resolve(), timer, last = -Infinity, point;
  const leave = instance => { try { instance?.leave(); } catch {} };
  function move(next) {
    point = next;
    if (!enabled || !api || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      last = performance.now();
      try { api?.move(point); } catch {}
    }, Math.max(0, 200 - (performance.now() - last)));
  }
  function enable(next) {
    if (next === enabled) return queue;
    enabled = next;
    const turn = ++generation;
    clearTimeout(timer); timer = undefined; last = -Infinity;
    leave(api); api = null;
    onChange(null);
    queue = queue.then(async () => {
      if (!enabled || generation !== turn) return;
      try {
        const module = await load();
        if (generation !== turn) return;
        const channel = module.createPresence?.() ?? module;
        api = channel;
        const joined = await channel.join(project, { initialPoint: point, onChange(state) {
          if (turn === generation) onChange(visitors(state));
        } });
        if (generation !== turn || joined?.active === false) {
          leave(channel);
          if (api === channel) api = null;
        } else if (point) move(point);
      } catch { if (generation === turn) { leave(api); api = null; onChange(null); } }
    });
    return queue;
  }
  return { enable, move };
}

export function mountPresence(motion) {
  const book = document.getElementById('book'), toggle = document.getElementById('people-toggle');
  const count = document.getElementById('people-count');
  let wanted = !motion.matches, available = false, state;
  function paint() {
    for (const marker of book.querySelectorAll('.visitor')) marker.remove();
    count.textContent = state ? state.count + (state.count === 1 ? ' person here' : ' people here') : '';
    for (const peer of state?.peers ?? []) {
      const card = book.querySelector('[data-plate="' + peer.slot + '"]');
      if (!card) continue;
      const dot = document.createElement('span');
      dot.className = 'visitor';
      dot.title = peer.name;
      dot.setAttribute('role', 'img');
      dot.setAttribute('aria-label', peer.name + ' viewing plate ' + peer.slot.slice(1));
      dot.style.left = (4 + 92 * peer.x) + '%';
      dot.style.top = (4 + 92 * peer.y) + '%';
      card.append(dot);
    }
  }
  const presence = presenceController(next => { state = next; paint(); });
  function sync() {
    toggle.setAttribute('aria-pressed', String(wanted));
    void presence.enable(available && wanted && !document.hidden);
  }
  toggle.onclick = () => { wanted = !wanted; sync(); };
  motion.addEventListener('change', () => { wanted = !motion.matches; sync(); });
  function point(event) {
    const card = event.target.closest('[data-plate]');
    if (!card || !validId(card.dataset.plate)) return;
    const rect = card.getBoundingClientRect();
    presence.move(event.type === 'focusin' ? sheetPoint(card.dataset.plate)
      : sheetPoint(card.dataset.plate, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height));
  }
  book.addEventListener('pointermove', point);
  book.addEventListener('focusin', point);
  return { paint, enable(on) { available = on; sync(); } };
}
