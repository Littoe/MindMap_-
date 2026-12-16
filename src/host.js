/*
 * 宿主适配层：同一套画布代码运行在三种环境里。
 *  - vscode：Cursor / VS Code 自定义编辑器（文档即 .mindmap 文件）
 *  - chrome：浏览器扩展侧边栏 / 标签页（配合 Kimi 网页版使用）
 *  - web：直接用浏览器打开 index.html
 */
(function () {
  'use strict';
  const GM = (window.GM = window.GM || {});

  function toBytes(data) {
    return typeof data === 'string' ? new TextEncoder().encode(data) : data;
  }

  function toBase64(bytes) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }

  function download(name, mime, data) {
    const blob = new Blob([toBytes(data)], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  function pickFile() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.mindmap,.json,application/json';
      input.onchange = () => {
        const f = input.files && input.files[0];
        if (!f) return resolve(null);
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => resolve(null);
        r.readAsText(f, 'utf-8');
      };
      input.click();
    });
  }

  async function copyViaBrowser(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (__) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  function localHost(kind) {
    const KEY = 'grid-mindmap:doc';
    const VKEY = 'grid-mindmap:view';
    let listener = null;
    window.addEventListener('storage', (e) => {
      if (e.key !== KEY || !e.newValue || !listener) return;
      try { listener(JSON.parse(e.newValue)); } catch (_) { /* 忽略损坏数据 */ }
    });
    const read = (k) => {
      try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; }
    };
    const isFullTab = /[?&]full=1/.test(location.search);
    return {
      kind,
      handlesUndo: false,
      canOpenFullTab: kind === 'chrome' && !isFullTab,
      load: () => Promise.resolve(read(KEY)),
      save(doc) {
        try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch (_) { /* 存储已满 */ }
      },
      loadView: () => read(VKEY),
      saveView(v) {
        try { localStorage.setItem(VKEY, JSON.stringify(v)); } catch (_) { /* 忽略 */ }
      },
      onExternalChange(fn) { listener = fn; },
      exportFile(name, mime, data) {
        download(name, mime, data);
        return Promise.resolve(true);
      },
      openFile: pickFile,
      copyText: copyViaBrowser,
      openFullTab() {
        window.open(location.pathname + '?full=1', '_blank');
      },
    };
  }

  function vscodeHost() {
    const api = acquireVsCodeApi(); // eslint-disable-line no-undef
    let listener = null;
    let resolveInit;
    const initial = new Promise((r) => { resolveInit = r; });
    let pendingOpen = null;

    window.addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.type === 'init') resolveInit(m.doc || null);
      else if (m.type === 'update' && listener) listener(m.doc);
      else if (m.type === 'openResult' && pendingOpen) {
        pendingOpen(m.text || null);
        pendingOpen = null;
      }
    });
    api.postMessage({ type: 'ready' });

    return {
      kind: 'vscode',
      handlesUndo: true,
      canOpenFullTab: false,
      load: () => initial,
      save: (doc) => api.postMessage({ type: 'change', doc }),
      loadView: () => (api.getState() || {}).view || null,
      saveView(v) {
        api.setState(Object.assign({}, api.getState() || {}, { view: v }));
      },
      onExternalChange(fn) { listener = fn; },
      exportFile(name, mime, data) {
        api.postMessage({ type: 'export', name, mime, base64: toBase64(toBytes(data)) });
        return Promise.resolve(true);
      },
      openFile() {
        return new Promise((resolve) => {
          pendingOpen = resolve;
          api.postMessage({ type: 'open' });
        });
      },
      async copyText(text) {
        api.postMessage({ type: 'copy', text });
        return true;
      },
      undo: () => api.postMessage({ type: 'undo' }),
      redo: () => api.postMessage({ type: 'redo' }),
    };
  }

  GM.createHost = function () {
    if (typeof acquireVsCodeApi === 'function') return vscodeHost();
    const isExt = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id;
    return localHost(isExt ? 'chrome' : 'web');
  };
})();
