// Shared by the pickers over the game (maps and routines).

export function el(tag: string, cls: string, text = '') {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** Move the window by its header, by hand, when it's open without the focus (Linux: window managers leave it alone). */
export function dragByHeader(byHand: () => boolean) {
  let dragging = false;
  let dragFrame = 0;
  document.querySelector('header')!.addEventListener('mousedown', (e) => {
    if (!byHand() || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragging = true;
    window.rlj.pickerDrag('start');
  });
  window.addEventListener('mousemove', () => {
    if (!dragging || dragFrame) return;
    dragFrame = requestAnimationFrame(() => {
      dragFrame = 0;
      if (dragging) window.rlj.pickerDrag('move');
    });
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    window.rlj.pickerDrag('end');
  });
}
