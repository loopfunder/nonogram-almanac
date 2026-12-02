import { deskRead, handle, project, validId } from './live-book.js';

export function planReplay(pictures, history) {
  const built = new Map(pictures.map(p => [p.id, p]));
  const steps = [], covered = new Set(), former = new Set();
  function add(row, at, remove, order) { steps.push({ row, at, remove, order }); }
  for (const row of history) {
    if (!validId(row?.item_id) || !Number.isFinite(Date.parse(row.accepted_at))) continue;
    // A removed occupant never appears in the public replay; a refill arrives as a normal placement.
    if (row.removed_at) continue;
    const start = Date.parse(row.accepted_at), end = Date.parse(row.removed_at);
    add(row, row.accepted_at, false, start);
    if (Number.isFinite(end) && end >= start) {
      former.add(row.item_id);
      add(row, row.removed_at, true, end);
    } else covered.add(row.item_id);
  }
  for (const p of pictures) {
    if (!covered.has(p.id)) add({ item_id: p.id, title: p.title, handle: p.author }, null, false, former.has(p.id) ? Infinity : -Infinity);
  }
  steps.sort((a, b) => a.order - b.order || a.row.item_id.localeCompare(b.row.item_id)
    || Date.parse(a.row.accepted_at) - Date.parse(b.row.accepted_at) || Number(a.remove) - Number(b.remove));
  if ([...covered].some(id => !built.has(id))) steps.push({ present: true });
  return {
    steps, duration: Math.min(40000, steps.length * 250),
    frame(position) {
      if (position >= steps.length) return { pictures, outlines: [] };
      const active = new Map();
      for (const { row, remove } of steps.slice(0, position)) {
        if (!remove) active.set(row.item_id, row);
        else if (active.get(row.item_id) === row) active.delete(row.item_id);
      }
      const outlines = [], visible = [];
      for (const [id, row] of active) {
        if (built.has(id) && !row.removed_at) visible.push(built.get(id));
        else outlines.push(row);
      }
      return { pictures: visible, outlines };
    },
  };
}

export function replayControls({ world, motion, draw, mode }) {
  const get = id => document.getElementById(id);
  const play = get('replay-play'), scrub = get('replay-step'), panel = get('replay-controls');
  const back = get('back-live'), link = get('replay-link');
  let active = false, generation = 0, historyRead, plan, clock = 0, step = 0, timer, partial;
  function pause() {
    cancelAnimationFrame(timer);
    timer = undefined;
    play.textContent = plan && step === plan.steps.length ? 'Play again' : 'Play';
  }
  function show(position, animate = false) {
    step = position;
    scrub.value = step;
    const frame = plan.frame(step), last = plan.steps[step - 1], total = frame.pictures.length + frame.outlines.length;
    const date = last?.at ? new Date(last.at).toISOString().slice(0, 10) + ' UTC' : 'Date unrecorded';
    const published = !last?.row?.removed_at && frame.pictures.find(p => p.id === last?.row?.item_id);
    const title = published?.title || last?.row?.title || last?.row?.item_id;
    const credit = handle(last?.row?.handle);
    const label = last?.present ? 'Published collection' : last ? [title, last.remove ? 'Removed' : credit ? 'Placed by ' + credit : 'Placed', date].join(' · ') : 'Before the first plate';
    const caption = [label, total + (total === 1 ? ' plate' : ' plates'), step === plan.steps.length ? 'Present edition' : '', partial ? 'Partial history' : ''].filter(Boolean).join(' · ');
    get('replay-caption').textContent = caption;
    scrub.setAttribute('aria-valuetext', caption);
    draw(frame, animate && !last?.remove ? last?.row?.item_id : null, step === plan.steps.length);
  }
  function start() {
    if (!plan?.steps.length) return;
    if (step === plan.steps.length) show(0);
    clock = step * plan.duration / plan.steps.length;
    let previous = performance.now();
    play.textContent = 'Pause';
    function tick(now) {
      clock += Math.max(0, now - previous) * Number(get('replay-speed').value);
      previous = now;
      const next = Math.min(plan.steps.length, Math.floor(clock * plan.steps.length / plan.duration));
      if (next !== step) show(next, true);
      if (next === plan.steps.length) pause();
      else timer = requestAnimationFrame(tick);
    }
    timer = requestAnimationFrame(tick);
  }
  async function set(enabled, focus = false) {
    if (active === enabled) return;
    active = enabled;
    const turn = ++generation;
    pause(); plan = null;
    panel.hidden = !enabled;
    link.hidden = enabled;
    mode(enabled);
    if (focus) (enabled ? back : link).focus();
    if (!enabled) return;
    if (!focus) panel.scrollIntoView({ block: 'start', behavior: 'instant' });
    play.disabled = scrub.disabled = true;
    get('replay-caption').textContent = 'Opening the history…';
    draw({ pictures: [], outlines: [] }, null, false);
    historyRead ??= deskRead('timeline', '', AbortSignal.timeout(6000)).then(data =>
      data?.project === project && Array.isArray(data.items) ? data : null).catch(() => null);
    const data = await historyRead;
    if (turn !== generation) return;
    plan = planReplay(world.pictures, data?.items ?? []);
    partial = !data || data.truncated;
    scrub.max = plan.steps.length;
    play.disabled = scrub.disabled = !plan.steps.length;
    show(0); pause();
    if (!motion.matches && !document.hidden) start();
  }
  function change(enabled) {
    const url = new URL(location.href);
    if (enabled) { url.searchParams.set('replay', '1'); url.hash = ''; }
    else url.searchParams.delete('replay');
    window.history.pushState(null, '', url);
    void set(enabled, true);
  }
  link.onclick = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    change(true);
  };
  back.onclick = () => change(false);
  play.onclick = () => timer === undefined ? start() : pause();
  scrub.oninput = () => { show(scrub.valueAsNumber); pause(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  motion.addEventListener('change', () => { if (motion.matches) pause(); });
  return { sync() { void set(new URLSearchParams(location.search).get('replay') === '1'); }, change };
}
