// 在 Kimi 页面右下角放一个可拖动的“导图”按钮，点击打开侧边栏画布。
(() => {
  if (document.getElementById('gm-kimi-launcher')) return;
  const btn = document.createElement('button');
  btn.id = 'gm-kimi-launcher';
  btn.type = 'button';
  btn.title = '打开格点思维导图（可拖动）';
  btn.textContent = '导图';

  let start = null;
  let moved = false;
  btn.addEventListener('pointerdown', (e) => {
    start = { x: e.clientX, y: e.clientY, r: btn.getBoundingClientRect() };
    moved = false;
    btn.setPointerCapture(e.pointerId);
  });
  btn.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    btn.style.left = Math.max(4, Math.min(innerWidth - start.r.width - 4, start.r.left + dx)) + 'px';
    btn.style.top = Math.max(4, Math.min(innerHeight - start.r.height - 4, start.r.top + dy)) + 'px';
    btn.style.right = 'auto';
    btn.style.bottom = 'auto';
  });
  btn.addEventListener('pointerup', () => {
    start = null;
  });
  btn.addEventListener('click', () => {
    if (moved) return;
    chrome.runtime.sendMessage({ type: 'gm-open-panel' });
  });

  document.documentElement.appendChild(btn);
})();
