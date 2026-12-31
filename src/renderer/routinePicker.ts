// The routines over the game (F4 or a controller shortcut): pick one with the arrows, the D-pad or the mouse, and Enter
// starts it for today, or goes on with one that isn't finished. The app window does the work (routinesRuntime.ts).
import type { RoutinePickerState, RoutineRow } from '../shared/routinePicker';
import { dragByHeader, el } from './lib/pickerPage';

const $ = (id: string) => document.getElementById(id)!;
const list = $('list');
const go = $('go') as HTMLButtonElement;

let state: RoutinePickerState = { rows: [] };
let selected = '';
let keepGameFocus = false;

const current = () => state.rows.find((r) => r.id === selected);

function row(r: RoutineRow) {
  const box = el('div', `row ${r.id === selected ? 'sel' : ''}`);
  box.dataset.id = r.id;
  box.setAttribute('role', 'option');
  box.setAttribute('aria-selected', String(r.id === selected));
  const top = el('div', 'top');
  const text = el('div', 'text');
  text.append(el('div', 'name', r.name), el('div', 'sub', r.sub));
  top.append(text);
  if (r.resume) top.append(el('span', 'tag', 'NOT FINISHED'));
  else if (r.done) top.append(el('span', 'tag done', 'DONE TODAY'));
  box.append(top);
  if (r.resume) {
    const bar = el('div', 'bar');
    const fill = el('div', '');
    fill.style.width = `${Math.round((r.progress ?? 0) * 100)}%`;
    bar.append(fill);
    box.append(bar);
  }
  const items = el('div', 'items');
  for (const i of r.items) {
    const line = el('div', `item ${i.done ? 'done' : i.next ? 'next' : ''}`);
    if (r.resume) line.append(el('span', 'tick', i.done ? '✓' : i.next ? '▶' : ''));
    const dot = el('span', 'dot');
    dot.style.background = i.color ?? '#77839d';
    line.append(dot, el('span', 'what', i.name), el('span', 'val', i.value));
    items.append(line);
  }
  box.append(items);
  box.addEventListener('click', () => select(r.id));
  box.addEventListener('dblclick', start);
  return box;
}

function render() {
  if (!current()) selected = state.rows[0]?.id ?? '';
  const top = list.scrollTop;
  $('count').textContent = state.rows.length ? String(state.rows.length) : '';
  list.replaceChildren(...(state.rows.length ? state.rows.map(row) : [el('div', 'empty', 'No routines yet. Make one on the Routines page of RL Journal NewPath.')]));
  list.scrollTop = top;
  renderFooter();
}

function renderFooter() {
  const r = current();
  const box = $('status');
  const question = state.question?.id === selected ? state.question : undefined;
  box.className = `status ${question ? 'wait' : state.blocked ? 'error' : ''} ${question || state.blocked ? '' : 'hidden'}`;
  box.replaceChildren(...(question ? [el('b', '', question.title), question.body] : [state.blocked ?? '']));
  go.disabled = !r || !!state.blocked;
  go.textContent = question ? 'Yes, start this one' : (r?.action ?? 'Start');
  go.title = go.textContent;
  const does = r?.resume ? 'resume' : 'start';
  const or = (key: string, button?: string) => (button ? `${key} / ${button}` : key);
  $('keys').textContent = `${or('↑ ↓', state.pad && 'D-pad')} pick · ${or('Enter', state.pad?.go)} ${does} · ${or('Esc', state.pad?.close)} close`;
}

function select(id: string) {
  selected = id;
  for (const r of list.children) {
    const on = (r as HTMLElement).dataset.id === id;
    r.classList.toggle('sel', on);
    r.setAttribute('aria-selected', String(on));
    // The top line in view first: an open one can be taller than the list.
    if (on) r.scrollIntoView({ block: 'nearest' });
  }
  renderFooter();
}

function start() {
  if (current() && !state.blocked) window.rlj.routinesGo(selected);
}

function move(by: number) {
  const i = state.rows.findIndex((r) => r.id === selected);
  const next = state.rows[Math.max(0, Math.min(state.rows.length - 1, i + by))];
  if (next) select(next.id);
}

const STEPS: Record<string, number> = { Up: -1, Down: 1, PageUp: -4, PageDown: 4, Home: -1e6, End: 1e6 };
document.addEventListener('keydown', (e) => {
  const key = e.key.replace('Arrow', '');
  if (key === 'Escape') void window.rlj.pickerHide();
  else if (key === 'Enter') {
    e.preventDefault();
    if (!e.repeat) start();
  } else if (key in STEPS) {
    e.preventDefault();
    move(STEPS[key]);
  }
});
// The controller, and on Linux (open without the focus) the keyboard as well.
window.rlj.onPickerKey((k) => {
  if (typeof k === 'object') return;
  if (k === 'Enter') start();
  else if (k in STEPS) move(STEPS[k]);
});
dragByHeader(() => keepGameFocus);
go.addEventListener('click', start);
$('close').addEventListener('click', () => void window.rlj.pickerHide());

window.rlj.onRoutinesState((s) => {
  state = s;
  render();
});
window.rlj.onPickerShown((info) => {
  keepGameFocus = !!info?.keepGameFocus;
  document.body.classList.toggle('keep-focus', keepGameFocus);
  selected = '';
  // (The app window may still be filling it in: then it comes by itself.)
  void window.rlj.routinesGet().then((s) => {
    if (!s) return;
    state = s;
    render();
    list.scrollTop = 0;
  });
});
