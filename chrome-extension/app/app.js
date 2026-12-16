/* 格点思维导图：画布、交互、编辑与导出。 */
(function () {
  'use strict';
  const GM = window.GM;
  const host = GM.createHost();
  const EX = GM.exporter;

  // ---------- 常量 ----------
  const G = 24; // 一格的世界坐标尺寸
  const BG = '#fbfbf8';
  const FONT = '"SimHei","黑体","Heiti SC","STHeiti","Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';
  const font = (px) => `${px.toFixed(2)}px ${FONT}`;
  const SIDES = GM.SIDES;
  const NODE_COLORS = {
    default: { fill: '#ffffff', stroke: '#3c3c3c', name: '默认' },
    blue: { fill: '#e8f1ff', stroke: '#3b7ddd', name: '蓝' },
    green: { fill: '#e7f7ec', stroke: '#2f9e5b', name: '绿' },
    yellow: { fill: '#fff6d8', stroke: '#c9971a', name: '黄' },
    red: { fill: '#ffeaea', stroke: '#d9483b', name: '红' },
    purple: { fill: '#f2ebff', stroke: '#7c5cd6', name: '紫' },
    gray: { fill: '#f1f3f5', stroke: '#868e96', name: '灰' },
  };
  const LINK_DEFAULT_COLOR = '#555555';
  const STICKER_COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];
  // 贴纸半径（格）：小 / 中 / 大 直径分别为 0.7 / 1.2 / 1.7 格
  const STICKER_SIZES = { S: 0.35, M: 0.6, L: 0.85 };
  const ANCHOR_ID = '__anchor__';
  const RANGE_COLORS = ['#3b7ddd', '#2f9e5b', '#c9971a', '#d9483b', '#7c5cd6', '#f783ac', '#38d9a9', '#868e96'];
  // 节点 - 子节点 - 孙节点 的非透明度
  const LEVEL_ALPHA = [1, 0.8, 0.6];
  const LABEL_SIDES = ['auto', 'left', 'right'];
  const STICKER_MAX = 8;
  const LINK_STYLES = {
    thick: { w: 3, dash: [] },
    thin: { w: 1.5, dash: [] },
    longdash: { w: 1.5, dash: [10, 6] },
    shortdash: { w: 1.5, dash: [3, 4] },
  };
  const ARROW_KEYS = ['none', 'forward', 'backward', 'both'];
  const MAX_CELLS = 60;
  const MAX_ROUTES = 8;
  const MAX_DEPTH = 3; // 节点 - 子节点 - 孙节点
  const ACCENT = '#3b7ddd';

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  const ctxBar = $('ctx');
  const editor = $('editor');
  const tray = $('tray');
  const mctx = document.createElement('canvas').getContext('2d');

  // ---------- 状态 ----------
  const emptyDoc = () => ({ app: 'grid-mindmap', version: 1, grid: G, nodes: [], links: [], stickers: [], ranges: [], anchor: null });
  let doc = emptyDoc();
  let nodeById = new Map(), linkById = new Map(), stickerById = new Map(), rangeById = new Map();
  let rangeColor = RANGE_COLORS[0];
  const routes = new Map();
  const view = { ox: 120, oy: 120, z: 1 };
  const ui = {
    sel: new Set(),
    expanded: null, // 当前点开描述的节点 id
    hoverNode: null,
    creating: null, // { anchor, cur } 双击后的待铺开状态
    rangeMode: false, // 点了“范围”后等待在画布上拖出方框
    anchorMode: false, // 点了“锚点”后等待在空白格点上插图钉
    partialExport: false, // 部分导出：等待拖出导出区域
    partialRect: null, // 已划定、待选画布/框架的导出区域 {x,y,w,h}
    editing: null,
    pointerW: null,
  };
  let drag = null;
  let lastDown = null;
  let W = 0, H = 0, dpr = 1;
  let renderQueued = false;
  let composing = false;

  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const toWorld = (sx, sy) => ({ x: (sx - view.ox) / view.z, y: (sy - view.oy) / view.z });
  const toScreen = (wx, wy) => ({ x: wx * view.z + view.ox, y: wy * view.z + view.oy });
  const cellOf = (w) => ({ cx: Math.floor(w.x / G), cy: Math.floor(w.y / G) });
  const stickerR = (s) => (STICKER_SIZES[s.size] || STICKER_SIZES.M) * G;
  const inRect = (p, x, y, w, h) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;

  let childrenOf = new Map();
  let hiddenIds = new Set();

  function reindex() {
    nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
    linkById = new Map(doc.links.map((l) => [l.id, l]));
    stickerById = new Map(doc.stickers.map((s) => [s.id, s]));
    rangeById = new Map(doc.ranges.map((r) => [r.id, r]));
    childrenOf = new Map();
    for (const n of doc.nodes) {
      if (!n.parent || !nodeById.has(n.parent)) continue;
      if (!childrenOf.has(n.parent)) childrenOf.set(n.parent, []);
      childrenOf.get(n.parent).push(n);
    }
    hiddenIds = new Set();
    const hide = (id) => {
      for (const c of childrenOf.get(id) || []) {
        if (hiddenIds.has(c.id)) continue;
        hiddenIds.add(c.id);
        hide(c.id);
      }
    };
    for (const n of doc.nodes) if (n.collapsed) hide(n.id);
  }

  const isVisible = (n) => !hiddenIds.has(n.id);
  const visibleNodes = () => doc.nodes.filter(isVisible);

  function depthOf(n) {
    let d = 1;
    let p = n;
    while (p.parent && nodeById.has(p.parent) && d <= MAX_DEPTH) {
      p = nodeById.get(p.parent);
      d++;
    }
    return d;
  }

  const alphaOf = (n) => (n ? LEVEL_ALPHA[clamp(depthOf(n), 1, LEVEL_ALPHA.length) - 1] : 1);

  // 连线属于较深一级的端点，非透明度跟随它
  function linkAlpha(l) {
    return Math.min(alphaOf(nodeById.get(l.from)), alphaOf(nodeById.get(l.to)));
  }

  // 父子连线跟随上级节点的颜色，其余连线为默认深灰
  function linkColor(l) {
    const a = nodeById.get(l.from), b = nodeById.get(l.to);
    if (!a || !b) return LINK_DEFAULT_COLOR;
    const upper = b.parent === a.id ? a : a.parent === b.id ? b : null;
    if (!upper) return LINK_DEFAULT_COLOR;
    return (NODE_COLORS[upper.color] || NODE_COLORS.default).stroke;
  }

  function descendants(id) {
    const out = [];
    const walk = (i) => {
      for (const c of childrenOf.get(i) || []) {
        out.push(c);
        walk(c.id);
      }
    };
    walk(id);
    return out;
  }

  function withDescendants(ids) {
    const set = new Set(ids);
    for (const id of ids) for (const d of descendants(id)) set.add(d.id);
    return set;
  }

  function normalize(d) {
    const out = emptyDoc();
    if (!d || typeof d !== 'object') return out;
    const num = (v, def) => (Number.isFinite(+v) ? +v : def);
    const str = (v) => (v == null ? '' : String(v));
    out.nodes = (Array.isArray(d.nodes) ? d.nodes : []).filter((n) => n && n.id != null).map((n) => ({
      id: String(n.id),
      x: Math.round(num(n.x, 0)),
      y: Math.round(num(n.y, 0)),
      w: clamp(Math.round(num(n.w, 4)), 1, MAX_CELLS),
      h: clamp(Math.round(num(n.h, 2)), 1, MAX_CELLS),
      text: str(n.text),
      desc: str(n.desc),
      color: NODE_COLORS[n.color] ? n.color : 'default',
      pinned: !!n.pinned,
      parent: n.parent != null ? String(n.parent) : null,
      collapsed: !!n.collapsed,
    }));
    const ids = new Set(out.nodes.map((n) => n.id));
    const byId = new Map(out.nodes.map((n) => [n.id, n]));
    for (const n of out.nodes) {
      if (n.parent && (!ids.has(n.parent) || n.parent === n.id)) n.parent = null;
    }
    // 去掉成环或超过三级的父子关系
    for (const n of out.nodes) {
      let p = n, d = 1;
      const seen = new Set([n.id]);
      while (p.parent) {
        const q = byId.get(p.parent);
        if (!q || seen.has(q.id) || d >= MAX_DEPTH) { p.parent = null; break; }
        seen.add(q.id);
        p = q;
        d++;
      }
    }
    out.links = (Array.isArray(d.links) ? d.links : [])
      .filter((l) => l && l.id != null && ids.has(String(l.from)) && ids.has(String(l.to)) && String(l.from) !== String(l.to))
      .map((l) => ({
        id: String(l.id),
        from: String(l.from),
        to: String(l.to),
        style: LINK_STYLES[l.style] ? l.style : 'thin',
        arrow: ARROW_KEYS.includes(l.arrow) ? l.arrow : 'none',
        label: str(l.label),
        labelSide: LABEL_SIDES.includes(l.labelSide) ? l.labelSide : 'auto',
        sides: typeof l.sides === 'string' ? l.sides : null,
      }));
    out.ranges = (Array.isArray(d.ranges) ? d.ranges : []).filter((r) => r && r.id != null).map((r) => ({
      id: String(r.id),
      x: Math.round(num(r.x, 0)),
      y: Math.round(num(r.y, 0)),
      w: clamp(Math.round(num(r.w, 4)), 1, 400),
      h: clamp(Math.round(num(r.h, 4)), 1, 400),
      color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : RANGE_COLORS[0],
    }));
    out.stickers = (Array.isArray(d.stickers) ? d.stickers : []).filter((s) => s && s.id != null).map((s) => ({
      id: String(s.id),
      x: num(s.x, 0),
      y: num(s.y, 0),
      size: STICKER_SIZES[s.size] ? s.size : 'M',
      color: typeof s.color === 'string' && s.color ? s.color : STICKER_COLORS[0],
      text: [...str(s.text)].slice(0, STICKER_MAX).join(''),
    }));
    if (d.anchor && Number.isFinite(+d.anchor.x) && Number.isFinite(+d.anchor.y)) {
      out.anchor = { x: Math.round(+d.anchor.x), y: Math.round(+d.anchor.y) };
    }
    return out;
  }

  const fullDoc = () => ({
    app: 'grid-mindmap', version: 1, grid: G,
    nodes: doc.nodes, links: doc.links, stickers: doc.stickers, ranges: doc.ranges,
    anchor: doc.anchor ? { x: doc.anchor.x, y: doc.anchor.y } : null,
  });

  // ---------- 路由缓存 ----------
  const worldPts = (pts) => pts.map((p) => ({ x: (p.x * G) / 2, y: (p.y * G) / 2 }));

  function usedSides(nodeId, exceptId) {
    const s = new Set();
    for (const o of doc.links) {
      if (o.id === exceptId) continue;
      const r = routes.get(o.id);
      if (!r) continue;
      if (o.from === nodeId) s.add(r.chosen.fromSide);
      if (o.to === nodeId) s.add(r.chosen.toSide);
    }
    return s;
  }

  function routeOne(l, fast) {
    const a = nodeById.get(l.from), b = nodeById.get(l.to);
    if (!a || !b || !isVisible(a) || !isVisible(b)) { routes.delete(l.id); return; }
    const pool = visibleNodes();
    const occupied = [];
    for (const o of doc.links) {
      const r = o.id !== l.id && routes.get(o.id);
      if (!r) continue;
      const p = r.chosen.pts;
      for (let i = 0; i < p.length - 1; i++) occupied.push({ a: p[i], b: p[i + 1] });
    }
    const opts = { astar: !fast, usedFrom: usedSides(a.id, l.id), usedTo: usedSides(b.id, l.id), occupied };
    const cands = GM.routeLink(pool, a, b, opts);
    const best = cands[0];
    let alts = cands.filter((c) => c === best || !c.blocked).slice(0, MAX_ROUTES);
    let chosen = null;
    if (l.sides) {
      chosen = cands.find((c) => c.key === l.sides) || GM.routeLink(pool, a, b, { only: l.sides, astar: !fast })[0] || null;
      if (chosen && !alts.includes(chosen)) alts = [chosen, ...alts];
    }
    chosen = chosen || best;
    routes.set(l.id, { alts, chosen, pts: worldPts(chosen.pts), altPts: alts.map((c) => worldPts(c.pts)) });
  }

  function rerouteAll(fast) {
    routes.clear();
    for (const l of doc.links) routeOne(l, fast);
  }

  function rerouteFor(ids, fast) {
    for (const l of doc.links) if (ids.has(l.from) || ids.has(l.to)) routeOne(l, fast);
  }

  // ---------- 历史 / 持久化 ----------
  const history = { stack: [], idx: -1 };
  const snapshot = () => JSON.stringify({ nodes: doc.nodes, links: doc.links, stickers: doc.stickers, ranges: doc.ranges, anchor: doc.anchor });

  function pushHistory() {
    const s = snapshot();
    if (history.stack[history.idx] === s) return false;
    history.stack = history.stack.slice(0, history.idx + 1);
    history.stack.push(s);
    if (history.stack.length > 200) history.stack.shift();
    history.idx = history.stack.length - 1;
    return true;
  }

  function commit() {
    if (pushHistory()) host.save(fullDoc());
    refreshCtx();
    requestRender();
  }

  function applyDoc(d) {
    doc = normalize(d);
    reindex();
    for (const id of [...ui.sel]) {
      if (id === ANCHOR_ID) { if (!doc.anchor) ui.sel.delete(id); continue; }
      if (!nodeById.has(id) && !linkById.has(id) && !stickerById.has(id) && !rangeById.has(id)) ui.sel.delete(id);
    }
    if (ui.expanded && !nodeById.has(ui.expanded)) ui.expanded = null;
    rerouteAll();
    refreshCtx();
    requestRender();
  }

  function undo() {
    commitEdit();
    if (host.handlesUndo) return host.undo();
    if (history.idx <= 0) return toast('没有可撤销的操作');
    history.idx--;
    applyDoc(JSON.parse(history.stack[history.idx]));
    host.save(fullDoc());
  }

  function redo() {
    commitEdit();
    if (host.handlesUndo) return host.redo();
    if (history.idx >= history.stack.length - 1) return toast('没有可重做的操作');
    history.idx++;
    applyDoc(JSON.parse(history.stack[history.idx]));
    host.save(fullDoc());
  }

  let viewTimer = 0;
  function saveViewSoon() {
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => host.saveView({ ox: view.ox, oy: view.oy, z: view.z }), 300);
  }

  // ---------- 文本排版 ----------
  function wrap(text, maxW, f) {
    mctx.font = f;
    const out = [];
    for (const para of String(text).split('\n')) {
      if (para === '') { out.push(''); continue; }
      let line = '';
      for (const ch of para) {
        const t = line + ch;
        if (line && mctx.measureText(t).width > maxW) {
          const sp = line.lastIndexOf(' ');
          if (/[A-Za-z0-9]/.test(ch) && sp > 0) {
            out.push(line.slice(0, sp));
            line = line.slice(sp + 1) + ch;
          } else {
            out.push(line);
            line = ch === ' ' ? '' : ch;
          }
        } else {
          line = t;
        }
      }
      out.push(line);
    }
    return out;
  }

  const layoutCache = new Map();
  function nodeLayout(n) {
    const key = `n\u0001${n.text}\u0001${n.w}\u0001${n.h}`;
    const hit = layoutCache.get(key);
    if (hit) return hit;
    const pad = G * 0.3;
    const maxW = Math.max(4, n.w * G - pad * 2);
    const boxH = n.h * G;
    let fs = G * 0.6, lh = G;
    let lines = wrap(n.text, maxW, font(fs));
    const fits = () => (lines.length === 1 ? fs * 1.1 <= boxH : lines.length * lh <= boxH - G * 0.2);
    while (!fits() && fs > G * 0.3) {
      fs *= 0.9;
      lh = fs * 1.45;
      lines = wrap(n.text, maxW, font(fs));
    }
    const maxLines = Math.max(1, Math.floor((boxH - G * 0.1) / lh));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
    }
    const res = { fs, lh, lines };
    if (layoutCache.size > 3000) layoutCache.clear();
    layoutCache.set(key, res);
    return res;
  }

  // 描述框：刚好包住全部文字的最小矩形（世界像素坐标）。
  // 位置优先：无连线的下边 → 无连线的上边 → 无连线的左或右 → 有连线的下边。
  // 填写过程中高度始终比已填行数多一行，填完后恢复自适应。
  function descLayout(n) {
    const fs = G * 0.46, lh = G * 0.72, padX = G * 0.3, padY = G * 0.18, gap = 4;
    const text = n.desc || '';
    const shown = text || '点击这里填写描述…';
    const lines = wrap(shown, G * 14, font(fs));
    mctx.font = font(fs);
    let longest = 0;
    for (const line of lines) longest = Math.max(longest, mctx.measureText(line).width);
    const editing = ui.editing && ui.editing.type === 'desc' && ui.editing.id === n.id;
    const lineCount = editing ? lines.length + 1 : Math.max(1, lines.length);
    const w = Math.ceil(longest) + padX * 2;
    const h = lineCount * lh + padY * 2;
    const r = nodeRect(n);
    const used = usedSides(n.id);
    let side = 'bottom';
    if (!used.has('bottom')) side = 'bottom';
    else if (!used.has('top')) side = 'top';
    else if (!used.has('left')) side = 'left';
    else if (!used.has('right')) side = 'right';
    else side = 'bottom';
    let x, y;
    if (side === 'left') {
      x = r.x - gap - w;
      y = r.y + r.h / 2 - h / 2;
    } else if (side === 'right') {
      x = r.x + r.w + gap;
      y = r.y + r.h / 2 - h / 2;
    } else if (side === 'top') {
      x = r.x + r.w / 2 - w / 2;
      y = r.y - gap - h;
    } else {
      x = r.x + r.w / 2 - w / 2;
      y = r.y + r.h + gap;
    }
    return { x, y, w, h, side, fs, lh, padX, padY, lines, placeholder: !text };
  }

  const isExpanded = (n, exporting) => n.pinned || (!exporting && ui.expanded === n.id);

  function stickerLayout(s) {
    const r = stickerR(s);
    const chars = [...(s.text || '')];
    if (!chars.length) return { lines: [], fs: 0 };
    const half = Math.ceil(chars.length / 2);
    const lines = chars.length <= 4 ? [chars.join('')] : [chars.slice(0, half).join(''), chars.slice(half).join('')];
    let fs = lines.length === 1 ? r * 0.6 : r * 0.5;
    mctx.font = font(fs);
    const maxW = lines.length === 1 ? r * 1.55 : r * 1.4;
    const widest = Math.max(...lines.map((l) => mctx.measureText(l).width));
    if (widest > maxW) fs *= maxW / widest;
    return { lines, fs };
  }

  // 注释放在线段旁（水平线上方/下方，竖直线右侧/左侧），不压线，并尽量避开其他注释和节点。
  // want 为 left / right 时只放在沿 from→to 方向的左侧 / 右侧
  function placeLabel(text, pts, placed, obstacles, want) {
    const fs = G * 0.42;
    mctx.font = font(fs);
    const tw = mctx.measureText(text).width;
    const th = fs * 1.2;
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      segs.push({ i, len: Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y) });
    }
    segs.sort((p, q) => q.len - p.len);
    const cands = [];
    for (const { i } of segs) {
      const a = pts[i], b = pts[i + 1];
      if (a.y === b.y) {
        const cx = (a.x + b.x) / 2;
        const east = b.x > a.x;
        cands.push(
          { x: cx - tw / 2, y: a.y - 5 - th, side: 'above', rel: east ? 'left' : 'right' },
          { x: cx - tw / 2, y: a.y + 5, side: 'below', rel: east ? 'right' : 'left' },
        );
      } else {
        const cy = (a.y + b.y) / 2;
        const south = b.y > a.y;
        cands.push(
          { x: a.x + 7, y: cy - th / 2, side: 'right', rel: south ? 'left' : 'right' },
          { x: a.x - 7 - tw, y: cy - th / 2, side: 'left', rel: south ? 'right' : 'left' },
        );
      }
    }
    const pool = want === 'left' || want === 'right' ? cands.filter((c) => c.rel === want) : cands;
    const hits = (c) => {
      const r = { x: c.x - 3, y: c.y - 2, w: tw + 6, h: th + 4 };
      return placed.some((p) => rectsOverlap(r, p)) || obstacles.some((o) => rectsOverlap(r, o));
    };
    const pick = pool.find((c) => !hits(c)) || pool[0] || cands[0];
    return { x: pick.x, y: pick.y, w: tw, h: th, fs, side: pick.side };
  }

  let labelRects = new Map();
  function layoutLabels() {
    labelRects = new Map();
    const placed = [];
    const obstacles = visibleNodes().map(nodeRect);
    for (const r of routes.values()) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        obstacles.push({ x: Math.min(a.x, b.x) - 1, y: Math.min(a.y, b.y) - 1, w: Math.abs(a.x - b.x) + 2, h: Math.abs(a.y - b.y) + 2 });
      }
    }
    for (const l of doc.links) {
      const r = routes.get(l.id);
      if (!l.label || !r) continue;
      const lb = placeLabel(l.label, r.pts, placed, obstacles, l.labelSide);
      labelRects.set(l.id, lb);
      placed.push(lb);
    }
  }

  function labelLayout(l, r) {
    if (!l.label || !r) return null;
    return labelRects.get(l.id) || placeLabel(l.label, r.pts, [], [], l.labelSide);
  }

  // ---------- 几何 ----------
  const nodeRect = (n) => ({ x: n.x * G, y: n.y * G, w: n.w * G, h: n.h * G });

  function portWorld(n, side) {
    const r = nodeRect(n);
    switch (side) {
      case 'top': return { x: r.x + r.w / 2, y: r.y };
      case 'bottom': return { x: r.x + r.w / 2, y: r.y + r.h };
      case 'left': return { x: r.x, y: r.y + r.h / 2 };
      default: return { x: r.x + r.w, y: r.y + r.h / 2 };
    }
  }

  function distSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0;
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  function distPoly(p, pts) {
    let d = Infinity;
    for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, distSeg(p, pts[i], pts[i + 1]));
    return d;
  }

  const rectsOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  function overlapsAny(r, ignore) {
    return doc.nodes.some((n) => !(ignore && ignore.has(n.id)) && !hiddenIds.has(n.id) && rectsOverlap(r, n));
  }

  function nodeAt(w, margin) {
    const m = margin || 0;
    for (let i = doc.nodes.length - 1; i >= 0; i--) {
      if (hiddenIds.has(doc.nodes[i].id)) continue;
      const r = nodeRect(doc.nodes[i]);
      if (inRect(w, r.x - m, r.y - m, r.w + m * 2, r.h + m * 2)) return doc.nodes[i];
    }
    return null;
  }

  const hasContent = () => doc.nodes.length > 0 || doc.stickers.length > 0 || doc.ranges.length > 0 || !!doc.anchor;
  const gridPt = (w) => ({ gx: Math.round(w.x / G), gy: Math.round(w.y / G) });

  // 锚点只能插在节点、连线、贴纸以外的格点上
  function gridOccupied(gx, gy) {
    for (const n of doc.nodes) {
      if (!isVisible(n)) continue;
      if (gx >= n.x && gx <= n.x + n.w && gy >= n.y && gy <= n.y + n.h) return '节点';
    }
    const px = gx * G, py = gy * G;
    for (const l of doc.links) {
      const r = routes.get(l.id);
      if (!r) continue;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        if (a.y === b.y && Math.abs(py - a.y) < 0.5 && px >= Math.min(a.x, b.x) - 0.5 && px <= Math.max(a.x, b.x) + 0.5) return '连线';
        if (a.x === b.x && Math.abs(px - a.x) < 0.5 && py >= Math.min(a.y, b.y) - 0.5 && py <= Math.max(a.y, b.y) + 0.5) return '连线';
      }
    }
    for (const s of doc.stickers) {
      if (Math.hypot(s.x - px, s.y - py) <= stickerR(s)) return '贴纸';
    }
    return null;
  }

  function centerOnAnchor() {
    if (!doc.anchor) return false;
    view.ox = W / 2 - doc.anchor.x * G * view.z;
    view.oy = H / 2 - doc.anchor.y * G * view.z;
    saveViewSoon();
    requestRender();
    return true;
  }

  // 两个格点围成的范围（格），至少 1×1
  function rangeFromPts(a, b) {
    const x = Math.min(a.gx, b.gx), y = Math.min(a.gy, b.gy);
    return { x, y, w: Math.max(1, Math.abs(a.gx - b.gx)), h: Math.max(1, Math.abs(a.gy - b.gy)) };
  }

  // 点是否落在范围边缘附近（tol 为世界坐标容差）
  function onRangeEdge(w, rg, tol) {
    const x0 = rg.x * G, y0 = rg.y * G, x1 = (rg.x + rg.w) * G, y1 = (rg.y + rg.h) * G;
    if (w.x < x0 - tol || w.x > x1 + tol || w.y < y0 - tol || w.y > y1 + tol) return false;
    return Math.abs(w.x - x0) <= tol || Math.abs(w.x - x1) <= tol || Math.abs(w.y - y0) <= tol || Math.abs(w.y - y1) <= tol;
  }

  function rectFromCells(a, b) {
    const x = Math.min(a.cx, b.cx), y = Math.min(a.cy, b.cy);
    return {
      x, y,
      w: clamp(Math.abs(a.cx - b.cx) + 1, 1, MAX_CELLS),
      h: clamp(Math.abs(a.cy - b.cy) + 1, 1, MAX_CELLS),
    };
  }

  // ---------- 选择 ----------
  function selectionKind() {
    if (ui.partialRect) return 'partial';
    if (!ui.sel.size) return null;
    if (ui.sel.size === 1) {
      const id = [...ui.sel][0];
      if (id === ANCHOR_ID) return 'anchor';
      if (nodeById.has(id)) return 'node';
      if (linkById.has(id)) return 'link';
      if (stickerById.has(id)) return 'sticker';
      if (rangeById.has(id)) return 'range';
      return null;
    }
    return 'multi';
  }

  function singleSelected(kind) {
    if (ui.sel.size !== 1) return null;
    const id = [...ui.sel][0];
    if (kind === 'anchor') return id === ANCHOR_ID && doc.anchor ? doc.anchor : null;
    if (kind === 'node') return nodeById.get(id) || null;
    if (kind === 'link') return linkById.get(id) || null;
    if (kind === 'sticker') return stickerById.get(id) || null;
    if (kind === 'range') return rangeById.get(id) || null;
    return null;
  }

  function onSelChange() {
    if (ui.expanded && !(ui.sel.size === 1 && ui.sel.has(ui.expanded))) ui.expanded = null;
    refreshCtx();
    requestRender();
  }
  function selectOnly(id) { ui.sel = new Set(id ? [id] : []); onSelChange(); }
  function toggleSel(id) { if (ui.sel.has(id)) ui.sel.delete(id); else ui.sel.add(id); onSelChange(); }
  function clearSel() { ui.sel.clear(); onSelChange(); }

  function connectorNodes() {
    if (drag) return [];
    const set = new Set();
    if (ui.hoverNode && nodeById.has(ui.hoverNode)) set.add(nodeById.get(ui.hoverNode));
    for (const id of ui.sel) if (nodeById.has(id)) set.add(nodeById.get(id));
    return [...set];
  }

  // ---------- 子节点按钮（+ 新增 / − 收起 / +N 展开） ----------
  function treeButtons(n) {
    if (drag || hiddenIds.has(n.id)) return [];
    const kids = childrenOf.get(n.id) || [];
    const active = ui.hoverNode === n.id || ui.sel.has(n.id);
    const canAdd = depthOf(n) < MAX_DEPTH && !n.collapsed;
    const z = view.z;
    const r = nodeRect(n);
    const x = r.x + r.w + 14 / z;
    const y0 = r.y + Math.min(r.h / 2, G * 0.5);
    const out = [];
    if (kids.length) {
      out.push({ act: n.collapsed ? 'expand' : 'collapse', n, x, y: y0, count: n.collapsed ? descendants(n.id).length : 0 });
    }
    if (canAdd && active) out.push({ act: 'add', n, x, y: kids.length ? y0 + 20 / z : y0, count: 0 });
    return out;
  }

  function allTreeButtons() {
    const out = [];
    for (const n of doc.nodes) out.push(...treeButtons(n));
    return out;
  }

  const treeButtonHalfWidth = (b) => (b.act === 'expand' ? 15 : 8.5);

  function drawTreeButtons(c) {
    const z = view.z;
    for (const b of allTreeButtons()) {
      const hw = treeButtonHalfWidth(b) / z, hh = 8.5 / z;
      rr(c, b.x - hw, b.y - hh, hw * 2, hh * 2, hh);
      c.fillStyle = b.act === 'add' ? '#ffffff' : '#eef4fd';
      c.fill();
      c.lineWidth = 1.3 / z;
      c.strokeStyle = ACCENT;
      c.stroke();
      c.fillStyle = ACCENT;
      c.font = `bold ${(12 / z).toFixed(2)}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const label = b.act === 'add' ? '+' : b.act === 'collapse' ? '−' : `+${b.count}`;
      c.fillText(label, b.x, b.y + 0.5 / z);
    }
  }

  function suggestChildCell(n) {
    const kids = (childrenOf.get(n.id) || []).filter(isVisible);
    const x = n.x + n.w + 3;
    let y = kids.length ? Math.max(...kids.map((k) => k.y + k.h)) + 1 : n.y;
    for (let i = 0; i < 60 && overlapsAny({ x, y, w: 4, h: 2 }); i++) y++;
    return { cx: x, cy: y };
  }

  function onTreeButton(b, p) {
    const n = b.n;
    if (b.act === 'add') {
      const a = suggestChildCell(n);
      // 建议位置不在视野内时平移画布
      const tl = toScreen(a.cx * G, a.cy * G), br = toScreen((a.cx + 4) * G, (a.cy + 2) * G);
      const W = canvas.clientWidth, H = canvas.clientHeight, pad = 30;
      let dx = 0, dy = 0;
      if (br.x > W - pad) dx = W - pad - br.x;
      if (tl.x + dx < pad) dx = pad - tl.x;
      if (br.y > H - pad) dy = H - pad - br.y;
      if (tl.y + dy < pad + 50) dy = pad + 50 - tl.y;
      if (dx || dy) { view.ox += dx; view.oy += dy; saveViewSoon(); }
      ui.creating = { anchor: a, cur: { cx: a.cx + 3, cy: a.cy + 1 }, parent: n.id, origin: p ? { x: p.x, y: p.y } : null };
      hint(`为「${n.text || '未命名'}」拉出子节点：移动鼠标或拖动铺开方框，单击确定；Esc 取消`);
      requestRender();
      return;
    }
    n.collapsed = b.act === 'collapse';
    reindex();
    for (const id of [...ui.sel]) if (hiddenIds.has(id)) ui.sel.delete(id);
    if (ui.expanded && hiddenIds.has(ui.expanded)) ui.expanded = null;
    rerouteAll();
    onSelChange();
    commit();
    if (n.collapsed) toast(`已收起 ${descendants(n.id).length} 个下级节点`);
  }

  // ---------- 命中测试 ----------
  function hitTest(p, w) {
    const z = view.z;
    for (const b of allTreeButtons()) {
      const s = toScreen(b.x, b.y);
      if (Math.abs(p.x - s.x) <= treeButtonHalfWidth(b) + 2 && Math.abs(p.y - s.y) <= 10) return { type: 'tree', button: b };
    }
    const single = singleSelected('node');
    if (single) {
      const c = toScreen((single.x + single.w) * G, (single.y + single.h) * G);
      if (Math.hypot(p.x - c.x, p.y - c.y) <= 8) return { type: 'resize', node: single };
    }
    const sr = singleSelected('range');
    if (sr) {
      const c = toScreen((sr.x + sr.w) * G, (sr.y + sr.h) * G);
      if (Math.hypot(p.x - c.x, p.y - c.y) <= 8) return { type: 'rangeResize', range: sr };
    }
    for (const n of connectorNodes()) {
      for (const side of SIDES) {
        const q = portWorld(n, side);
        const s = toScreen(q.x, q.y);
        if (Math.hypot(p.x - s.x, p.y - s.y) <= 8) return { type: 'connector', node: n, side };
      }
    }
    for (let i = doc.stickers.length - 1; i >= 0; i--) {
      const s = doc.stickers[i];
      if (Math.hypot(w.x - s.x, w.y - s.y) <= stickerR(s)) return { type: 'sticker', sticker: s };
    }
    // 节点优先于描述框，避免描述遮盖节点时抢到点击
    const n = nodeAt(w);
    if (n) return { type: 'node', node: n };
    for (let i = doc.nodes.length - 1; i >= 0; i--) {
      const dn = doc.nodes[i];
      if (!isExpanded(dn) || !isVisible(dn)) continue;
      const L = descLayout(dn);
      if (inRect(w, L.x, L.y, L.w, L.h)) return { type: 'desc', node: dn };
    }
    if (doc.anchor) {
      const ax = doc.anchor.x * G, ay = doc.anchor.y * G;
      if (Math.hypot(w.x - ax, w.y - (ay - 14)) <= 12 / z || Math.hypot(w.x - ax, w.y - ay) <= 8 / z) {
        return { type: 'anchor' };
      }
    }
    const sl = singleSelected('link');
    if (sl) {
      const r = routes.get(sl.id);
      if (r) {
        for (let i = 0; i < r.alts.length; i++) {
          if (r.alts[i] === r.chosen) continue;
          if (distPoly(w, r.altPts[i]) * z <= 6) return { type: 'route', link: sl, cand: r.alts[i] };
        }
      }
    }
    for (let i = doc.links.length - 1; i >= 0; i--) {
      const l = doc.links[i];
      const r = routes.get(l.id);
      if (!r) continue;
      const lb = labelLayout(l, r);
      if (lb && inRect(w, lb.x - 3, lb.y - 3, lb.w + 6, lb.h + 6)) return { type: 'link', link: l };
      if (distPoly(w, r.pts) * z <= 6) return { type: 'link', link: l };
    }
    for (let i = doc.ranges.length - 1; i >= 0; i--) {
      if (onRangeEdge(w, doc.ranges[i], 6 / z)) return { type: 'range', range: doc.ranges[i] };
    }
    return { type: 'empty' };
  }

  // ---------- 绘制 ----------
  function rr(c, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function roundedPolyline(c, pts, radius) {
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], d = pts[i + 1];
      const r = Math.min(radius, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(d.x - b.x, d.y - b.y) / 2);
      c.arcTo(b.x, b.y, d.x, d.y, r);
    }
    c.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  }

  function drawGrid(c, vis, z) {
    let step = G;
    while (step * z < 10) step *= 2;
    const s = 2 / z;
    const x0 = Math.floor(vis.x0 / step) * step, y0 = Math.floor(vis.y0 / step) * step;
    const major = G * 5;
    c.fillStyle = '#cfcfc8';
    c.beginPath();
    for (let x = x0; x <= vis.x1; x += step) {
      for (let y = y0; y <= vis.y1; y += step) {
        if (step === G && x % major === 0 && y % major === 0) continue;
        c.rect(x - s / 2, y - s / 2, s, s);
      }
    }
    c.fill();
    if (step === G) {
      const m = 3 / z;
      c.fillStyle = '#b4b4ac';
      c.beginPath();
      for (let x = Math.floor(vis.x0 / major) * major; x <= vis.x1; x += major) {
        for (let y = Math.floor(vis.y0 / major) * major; y <= vis.y1; y += major) c.rect(x - m / 2, y - m / 2, m, m);
      }
      c.fill();
    }
  }

  function shorten(pts, atEnd, d) {
    const i = atEnd ? pts.length - 1 : 0;
    const j = atEnd ? pts.length - 2 : 1;
    const p = pts[i], q = pts[j];
    const len = Math.hypot(p.x - q.x, p.y - q.y);
    if (len <= d) return;
    pts[i] = { x: p.x + ((q.x - p.x) / len) * d, y: p.y + ((q.y - p.y) / len) * d };
  }

  function arrowHead(c, tip, from, len, wid, color) {
    const dx = tip.x - from.x, dy = tip.y - from.y;
    const l = Math.hypot(dx, dy) || 1;
    const ux = dx / l, uy = dy / l;
    const bx = tip.x - ux * len, by = tip.y - uy * len;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(tip.x, tip.y);
    c.lineTo(bx - uy * wid / 2, by + ux * wid / 2);
    c.quadraticCurveTo(tip.x - ux * len * 0.7, tip.y - uy * len * 0.7, bx + uy * wid / 2, by - ux * wid / 2);
    c.closePath();
    c.fill();
  }

  function drawLink(c, l, r, selected) {
    const st = LINK_STYLES[l.style] || LINK_STYLES.thin;
    const radius = G * 0.5;
    const color = linkColor(l);
    c.save();
    c.globalAlpha = linkAlpha(l);
    c.lineJoin = 'round';
    if (selected) {
      c.save();
      c.strokeStyle = 'rgba(59,125,221,0.22)';
      c.lineWidth = st.w + 9;
      c.lineCap = 'round';
      c.setLineDash([]);
      roundedPolyline(c, r.pts, radius);
      c.stroke();
      c.restore();
    }
    const pts = r.pts.map((p) => ({ x: p.x, y: p.y }));
    const startArrow = l.arrow === 'backward' || l.arrow === 'both';
    const endArrow = l.arrow === 'forward' || l.arrow === 'both';
    const al = 7 + st.w * 1.8, aw = al * 0.8;
    if (endArrow) shorten(pts, true, al * 0.75);
    if (startArrow) shorten(pts, false, al * 0.75);
    c.strokeStyle = color;
    c.lineWidth = st.w;
    c.lineCap = st.dash.length ? 'butt' : 'round';
    c.setLineDash(st.dash);
    roundedPolyline(c, pts, radius);
    c.stroke();
    c.setLineDash([]);
    const rp = r.pts;
    if (endArrow) arrowHead(c, rp[rp.length - 1], rp[rp.length - 2], al, aw, color);
    if (startArrow) arrowHead(c, rp[0], rp[1], al, aw, color);
    c.restore();
  }

  // 注释文字颜色与非透明度跟随所在连线
  function drawLabel(c, l, r, editing) {
    if (editing) return;
    const lb = labelLayout(l, r);
    if (!lb) return;
    c.save();
    c.globalAlpha = linkAlpha(l);
    c.fillStyle = linkColor(l);
    c.font = font(lb.fs);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(l.label, lb.x, lb.y + lb.h / 2 + 0.5);
    c.restore();
  }

  function drawNode(c, n, selected, exporting, frame) {
    const pal = NODE_COLORS[n.color] || NODE_COLORS.default;
    const r = nodeRect(n);
    const rad = Math.min(G * 0.45, r.w / 2, r.h / 2);
    c.save();
    c.globalAlpha = alphaOf(n);
    c.save();
    if (selected) {
      c.shadowColor = 'rgba(59,125,221,0.35)';
      c.shadowBlur = 10;
    } else if (!frame) {
      c.shadowColor = 'rgba(0,0,0,0.08)';
      c.shadowBlur = 4;
      c.shadowOffsetY = 1;
    }
    rr(c, r.x, r.y, r.w, r.h, rad);
    c.fillStyle = pal.fill;
    c.fill();
    c.restore();
    rr(c, r.x, r.y, r.w, r.h, rad);
    c.lineWidth = selected ? 2.2 : 1.4;
    c.strokeStyle = selected ? ACCENT : pal.stroke;
    c.stroke();

    const editingTitle = ui.editing && ui.editing.type === 'title' && ui.editing.id === n.id;
    if (!editingTitle) {
      const L = nodeLayout(n);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (n.text) {
        c.fillStyle = '#111';
        c.font = font(L.fs);
        const y0 = r.y + r.h / 2 - ((L.lines.length - 1) * L.lh) / 2;
        L.lines.forEach((line, i) => c.fillText(line, r.x + r.w / 2, y0 + i * L.lh + 0.5));
      } else if (!exporting) {
        c.fillStyle = '#b8b8b8';
        c.font = font(Math.min(G * 0.5, L.fs));
        c.fillText('双击输入', r.x + r.w / 2, r.y + r.h / 2);
      }
    }
    if (n.desc && !isExpanded(n, exporting)) {
      c.fillStyle = pal.stroke;
      c.globalAlpha *= 0.55;
      const cx = r.x + r.w / 2, by = r.y + r.h - 3.5;
      for (let i = -1; i <= 1; i++) {
        c.beginPath();
        c.arc(cx + i * 4, by, 1.2, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();
  }

  // 描述框跟随节点的非透明度，描述文字再低 10%
  function drawDesc(c, n, exporting, frame) {
    const pal = NODE_COLORS[n.color] || NODE_COLORS.default;
    const L = descLayout(n);
    const a = alphaOf(n);
    c.save();
    c.globalAlpha = a;
    c.save();
    if (!frame) {
      c.shadowColor = 'rgba(0,0,0,0.10)';
      c.shadowBlur = 6;
      c.shadowOffsetY = 2;
    }
    rr(c, L.x, L.y, L.w, L.h, Math.min(G * 0.3, L.h / 2));
    c.fillStyle = '#fffefa';
    c.fill();
    c.restore();
    rr(c, L.x, L.y, L.w, L.h, Math.min(G * 0.3, L.h / 2));
    c.lineWidth = 1;
    c.strokeStyle = pal.stroke;
    c.globalAlpha = a * 0.45;
    c.stroke();
    c.restore();
    if (ui.editing && ui.editing.type === 'desc' && ui.editing.id === n.id) return;
    if (L.placeholder && exporting) return;
    c.save();
    c.globalAlpha = Math.max(0.1, a - 0.1);
    c.fillStyle = L.placeholder ? '#aaaaaa' : '#444444';
    c.font = font(L.fs);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    L.lines.forEach((line, i) => c.fillText(line, L.x + L.padX, L.y + L.padY + i * L.lh + L.lh / 2));
    c.restore();
  }

  const hexA = (hex, a) => {
    const v = parseInt(hex.slice(1), 16);
    return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`;
  };

  // 范围：内部铺 20% 该颜色，边缘由 40% 该颜色的圆点组成（每半格一个）
  function drawRange(c, rg, edgeOnly) {
    const x = rg.x * G, y = rg.y * G, w = rg.w * G, h = rg.h * G;
    if (!edgeOnly) {
      c.fillStyle = hexA(rg.color, 0.2);
      c.fillRect(x, y, w, h);
    }
    c.fillStyle = hexA(rg.color, 0.4);
    c.beginPath();
    const dot = (px, py) => { c.moveTo(px + 2.2, py); c.arc(px, py, 2.2, 0, Math.PI * 2); };
    const step = G / 2;
    for (let i = 0; i <= rg.w * 2; i++) { dot(x + i * step, y); dot(x + i * step, y + h); }
    for (let j = 1; j < rg.h * 2; j++) { dot(x, y + j * step); dot(x + w, y + j * step); }
    c.fill();
  }

  function drawRanges(c, edgeOnly) {
    for (const rg of doc.ranges) drawRange(c, rg, edgeOnly);
  }

  function textColorOn(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return '#222';
    const v = parseInt(m[1], 16);
    const lum = (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
    return lum > 0.72 ? '#3a3a3a' : '#ffffff';
  }

  function drawSticker(c, s, selected, lifted, flat) {
    const r = stickerR(s);
    c.save();
    if (!flat) {
      c.shadowColor = 'rgba(0,0,0,0.28)';
      c.shadowBlur = lifted ? 16 : 6;
      c.shadowOffsetY = lifted ? 6 : 2;
    }
    c.beginPath();
    c.arc(s.x, s.y, r, 0, Math.PI * 2);
    c.fillStyle = s.color;
    c.fill();
    c.restore();
    const grad = c.createRadialGradient(s.x - r * 0.35, s.y - r * 0.45, r * 0.05, s.x, s.y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.45)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0)');
    c.beginPath();
    c.arc(s.x, s.y, r, 0, Math.PI * 2);
    c.fillStyle = grad;
    c.fill();
    if (selected) {
      c.lineWidth = 2.5;
      c.strokeStyle = ACCENT;
      c.beginPath();
      c.arc(s.x, s.y, r + 3, 0, Math.PI * 2);
      c.stroke();
    }
    if (ui.editing && ui.editing.type === 'sticker' && ui.editing.id === s.id) return;
    const L = stickerLayout(s);
    if (!L.lines.length) return;
    c.fillStyle = textColorOn(s.color);
    c.font = font(L.fs);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const lh = L.fs * 1.2;
    const y0 = s.y - ((L.lines.length - 1) * lh) / 2;
    L.lines.forEach((line, i) => c.fillText(line, s.x, y0 + i * lh + 0.5));
  }

  // 图钉锚点：针尖落在格点上
  function drawAnchor(c, selected) {
    if (!doc.anchor) return;
    const ax = doc.anchor.x * G, ay = doc.anchor.y * G;
    c.save();
    c.beginPath();
    c.moveTo(ax, ay);
    c.lineTo(ax - 4, ay - 12);
    c.lineTo(ax + 4, ay - 12);
    c.closePath();
    c.fillStyle = '#c92a2a';
    c.fill();
    c.beginPath();
    c.arc(ax, ay - 18, 8, 0, Math.PI * 2);
    c.fillStyle = '#e03131';
    c.fill();
    c.beginPath();
    c.arc(ax - 2.5, ay - 20.5, 2.8, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fill();
    c.beginPath();
    c.arc(ax, ay - 18, 8, 0, Math.PI * 2);
    c.lineWidth = selected ? 2.2 : 1.2;
    c.strokeStyle = selected ? ACCENT : '#9b1c1c';
    c.stroke();
    c.restore();
  }

  // frame：框架导出，不画阴影；only：范围导出时只画其中列出的节点 / 连线 / 贴纸
  // 描述框画在节点之下，不会遮盖节点框
  function drawContent(c, exporting, frame, only) {
    const sel = exporting ? new Set() : ui.sel;
    const keep = (kind, id) => !only || only[kind].has(id);
    layoutLabels();
    for (const l of doc.links) {
      const r = routes.get(l.id);
      if (r && keep('links', l.id)) drawLink(c, l, r, sel.has(l.id));
    }
    for (const l of doc.links) {
      const r = routes.get(l.id);
      const editing = !exporting && ui.editing && ui.editing.type === 'label' && ui.editing.id === l.id;
      if (r && keep('links', l.id)) drawLabel(c, l, r, editing);
    }
    const shown = visibleNodes().filter((n) => keep('nodes', n.id));
    for (const n of shown) if (isExpanded(n, exporting)) drawDesc(c, n, exporting, frame);
    for (const n of shown) drawNode(c, n, sel.has(n.id), exporting, frame);
    for (const s of doc.stickers) if (keep('stickers', s.id)) drawSticker(c, s, sel.has(s.id), false, frame);
  }

  function drawOverlays(c) {
    const z = view.z;
    // 待创建节点框预览
    const cr = drag && drag.type === 'create' ? drag : ui.creating;
    if (cr && cr.anchor) {
      const sameCell = cr.cur && cr.anchor.cx === cr.cur.cx && cr.anchor.cy === cr.cur.cy;
      const rc = cr.preview && sameCell ? cr.preview : rectFromCells(cr.anchor, cr.cur || cr.anchor);
      const bad = overlapsAny(rc);
      if (cr.parent && nodeById.has(cr.parent)) {
        const pr = nodeRect(nodeById.get(cr.parent));
        c.setLineDash([4 / z, 4 / z]);
        c.strokeStyle = 'rgba(59,125,221,0.6)';
        c.lineWidth = 1.2 / z;
        c.beginPath();
        c.moveTo(pr.x + pr.w, pr.y + pr.h / 2);
        c.lineTo(rc.x * G, (rc.y + rc.h / 2) * G);
        c.stroke();
        c.setLineDash([]);
      }
      rr(c, rc.x * G, rc.y * G, rc.w * G, rc.h * G, Math.min(G * 0.45, (rc.w * G) / 2, (rc.h * G) / 2));
      c.fillStyle = bad ? 'rgba(217,72,59,0.12)' : 'rgba(59,125,221,0.12)';
      c.fill();
      c.setLineDash([6 / z, 4 / z]);
      c.lineWidth = 1.5 / z;
      c.strokeStyle = bad ? '#d9483b' : ACCENT;
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = bad ? '#d9483b' : ACCENT;
      c.font = font(11 / z);
      c.textAlign = 'left';
      c.textBaseline = 'bottom';
      c.fillText(`${rc.w} × ${rc.h}`, rc.x * G, rc.y * G - 3 / z);
      c.fillStyle = ACCENT;
      c.fillRect(cr.anchor.cx * G + G * 0.35, cr.anchor.cy * G + G * 0.35, G * 0.3, G * 0.3);
    }

    // 正在拖出的范围 / 部分导出区域
    if (drag && (drag.type === 'rangeNew' || drag.type === 'partialNew')) {
      const rc = rangeFromPts(drag.a, drag.b);
      const col = drag.type === 'partialNew' ? ACCENT : rangeColor;
      if (drag.type === 'rangeNew') drawRange(c, { ...rc, color: rangeColor }, false);
      else {
        c.fillStyle = 'rgba(59,125,221,0.10)';
        c.fillRect(rc.x * G, rc.y * G, rc.w * G, rc.h * G);
      }
      c.setLineDash([6 / z, 4 / z]);
      c.lineWidth = 1.2 / z;
      c.strokeStyle = col;
      c.strokeRect(rc.x * G, rc.y * G, rc.w * G, rc.h * G);
      c.setLineDash([]);
      c.fillStyle = col;
      c.font = font(11 / z);
      c.textAlign = 'left';
      c.textBaseline = 'bottom';
      c.fillText(`${rc.w} × ${rc.h}`, rc.x * G, rc.y * G - 3 / z);
    }

    // 已划定的部分导出区域
    if (ui.partialRect) {
      const rc = ui.partialRect;
      c.fillStyle = 'rgba(59,125,221,0.08)';
      c.fillRect(rc.x * G, rc.y * G, rc.w * G, rc.h * G);
      c.setLineDash([5 / z, 4 / z]);
      c.lineWidth = 1.5 / z;
      c.strokeStyle = ACCENT;
      c.strokeRect(rc.x * G, rc.y * G, rc.w * G, rc.h * G);
      c.setLineDash([]);
    }

    drawAnchor(c, ui.sel.has(ANCHOR_ID));

    // 选中的范围：蓝色虚线框与右下角缩放手柄
    for (const id of ui.sel) {
      const rg = rangeById.get(id);
      if (!rg) continue;
      c.setLineDash([5 / z, 4 / z]);
      c.lineWidth = 1.5 / z;
      c.strokeStyle = ACCENT;
      c.strokeRect(rg.x * G, rg.y * G, rg.w * G, rg.h * G);
      c.setLineDash([]);
      if (ui.sel.size === 1 && !drag) {
        c.fillStyle = ACCENT;
        c.fillRect((rg.x + rg.w) * G - 4 / z, (rg.y + rg.h) * G - 4 / z, 8 / z, 8 / z);
      }
    }

    // 拖拽连线预览
    let from = null, to = null, target = null;
    if (drag && drag.type === 'linkDrag') {
      from = portWorld(nodeById.get(drag.from), drag.side);
      to = drag.cur;
      target = drag.target ? nodeById.get(drag.target) : null;
    }
    if (from && to) {
      c.setLineDash([6 / z, 4 / z]);
      c.strokeStyle = ACCENT;
      c.lineWidth = 1.5 / z;
      c.beginPath();
      c.moveTo(from.x, from.y);
      c.lineTo(to.x, to.y);
      c.stroke();
      c.setLineDash([]);
      if (target) {
        const r = nodeRect(target);
        rr(c, r.x - 3 / z, r.y - 3 / z, r.w + 6 / z, r.h + 6 / z, G * 0.5);
        c.lineWidth = 2 / z;
        c.stroke();
      }
    }

    // 选中连线时的备选路线
    const sl = singleSelected('link');
    if (sl && !drag) {
      const r = routes.get(sl.id);
      if (r && r.alts.length > 1) {
        r.alts.forEach((alt, i) => {
          if (alt === r.chosen) return;
          const pts = r.altPts[i];
          c.setLineDash([4 / z, 4 / z]);
          c.strokeStyle = 'rgba(59,125,221,0.55)';
          c.lineWidth = 1.5 / z;
          roundedPolyline(c, pts, G * 0.5);
          c.stroke();
          c.setLineDash([]);
          let bi = 0, bl = -1;
          for (let k = 0; k < pts.length - 1; k++) {
            const len = Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
            if (len > bl) { bl = len; bi = k; }
          }
          const mx = (pts[bi].x + pts[bi + 1].x) / 2, my = (pts[bi].y + pts[bi + 1].y) / 2;
          c.fillStyle = ACCENT;
          c.beginPath();
          c.arc(mx, my, 8 / z, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = '#fff';
          c.font = font(10 / z);
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(String(i + 1), mx, my + 0.5 / z);
        });
      }
    }

    // 连接点与缩放手柄
    for (const n of connectorNodes()) {
      for (const side of SIDES) {
        const q = portWorld(n, side);
        c.beginPath();
        c.arc(q.x, q.y, 4.5 / z, 0, Math.PI * 2);
        c.fillStyle = '#fff';
        c.fill();
        c.lineWidth = 1.5 / z;
        c.strokeStyle = ACCENT;
        c.stroke();
      }
    }
    const single = singleSelected('node');
    if (single && !drag) {
      const x = (single.x + single.w) * G, y = (single.y + single.h) * G;
      c.fillStyle = ACCENT;
      c.fillRect(x - 4 / z, y - 4 / z, 8 / z, 8 / z);
    }

    if (drag && drag.type === 'marquee') {
      const x = Math.min(drag.a.x, drag.b.x), y = Math.min(drag.a.y, drag.b.y);
      const w = Math.abs(drag.a.x - drag.b.x), h = Math.abs(drag.a.y - drag.b.y);
      c.fillStyle = 'rgba(59,125,221,0.08)';
      c.fillRect(x, y, w, h);
      c.strokeStyle = ACCENT;
      c.lineWidth = 1 / z;
      c.strokeRect(x, y, w, h);
    }

    drawTreeButtons(c);

    if (drag && drag.type === 'newSticker') drawSticker(c, drag.sticker, false, true);
  }

  function render() {
    renderQueued = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(dpr * view.z, 0, 0, dpr * view.z, dpr * view.ox, dpr * view.oy);
    const vis = { x0: -view.ox / view.z, y0: -view.oy / view.z, x1: (W - view.ox) / view.z, y1: (H - view.oy) / view.z };
    drawGrid(ctx, vis, view.z);
    drawRanges(ctx, false);
    drawContent(ctx, false);
    drawOverlays(ctx);
    positionCtx();
    placeEditor();
    $('zoomLabel').textContent = Math.round(view.z * 100) + '%';
    $('empty').hidden = hasContent() || !!ui.creating || ui.rangeMode || ui.anchorMode || ui.partialExport || !!ui.partialRect || !!drag;
  }

  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(render);
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    W = r.width;
    H = r.height;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    requestRender();
  }

  // ---------- 上下文工具条 ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const btn = (act, label, title, on, val) =>
    `<button class="cb${on ? ' on' : ''}" data-act="${act}"${val != null ? ` data-val="${esc(val)}"` : ''} title="${esc(title || '')}">${label}</button>`;
  const swatch = (act, val, fill, border, on, title) =>
    `<button class="sw${on ? ' on' : ''}" data-act="${act}" data-val="${esc(val)}" title="${esc(title || '')}" style="background:${fill};border-color:${border}"></button>`;
  const SEP = '<span class="sep"></span>';
  const lineIcon = (style) => {
    const s = LINK_STYLES[style];
    return `<svg width="30" height="12" viewBox="0 0 30 12"><line x1="2" y1="6" x2="28" y2="6" stroke="currentColor" stroke-width="${s.w}" stroke-dasharray="${s.dash.join(',')}"/></svg>`;
  };
  const arrowIcon = (a) => {
    const head = (x, dir) => `<path d="M${x} 6 l${-6 * dir} -4 v8 z" fill="currentColor"/>`;
    const start = a === 'backward' || a === 'both' ? head(2, -1) : '';
    const end = a === 'forward' || a === 'both' ? head(28, 1) : '';
    return `<svg width="30" height="12" viewBox="0 0 30 12"><line x1="${start ? 7 : 2}" y1="6" x2="${end ? 23 : 28}" y2="6" stroke="currentColor" stroke-width="1.5"/>${start}${end}</svg>`;
  };

  function refreshCtx() {
    const kind = selectionKind();
    let h = '';
    if (kind === 'node') {
      const n = singleSelected('node');
      h += btn('node-edit', '文字', '编辑节点文字（也可双击节点）');
      h += btn('node-desc', ui.expanded === n.id ? '收起描述' : '描述', '展开 / 收起描述');
      h += btn('node-pin', '固定展开', '固定后描述常驻展开（导出时也显示）', n.pinned);
      h += SEP;
      for (const [k, c] of Object.entries(NODE_COLORS)) h += swatch('node-color', k, c.fill, c.stroke, n.color === k, c.name);
      h += SEP + btn('delete', '删除', '删除（Delete）');
    } else if (kind === 'link') {
      const l = singleSelected('link');
      for (const s of Object.keys(LINK_STYLES)) h += btn('link-style', lineIcon(s), EX.STYLE_NAMES[s], l.style === s, s);
      h += SEP;
      for (const a of ARROW_KEYS) h += btn('link-arrow', arrowIcon(a), EX.ARROW_NAMES[a], l.arrow === a, a);
      h += SEP + btn('link-label', l.label ? '改注释' : '加注释', '在连线旁标注文字（也可双击连线）');
      if (l.label) {
        h += btn('link-side', '左侧', '注释放在连线左侧（沿起点→终点方向）；再点一次恢复自动', l.labelSide === 'left', 'left');
        h += btn('link-side', '右侧', '注释放在连线右侧（沿起点→终点方向）；再点一次恢复自动', l.labelSide === 'right', 'right');
      }
      const r = routes.get(l.id);
      if (r && r.alts.length > 1) {
        const i = Math.max(0, r.alts.indexOf(r.chosen));
        h += SEP + btn('link-route', '‹', '上一条路线', false, -1);
        h += `<span class="cl">路线 ${i + 1}/${r.alts.length}</span>`;
        h += btn('link-route', '›', '下一条路线（也可直接点画布上的虚线）', false, 1);
        h += btn('link-auto', '自动', '恢复自动选取最近路线', !l.sides);
      }
      h += SEP + btn('delete', '删除', '删除（Delete）');
    } else if (kind === 'sticker') {
      const s = singleSelected('sticker');
      h += btn('st-edit', '文字', `填写文字（最多 ${STICKER_MAX} 字）`);
      h += SEP;
      for (const c of STICKER_COLORS) h += swatch('st-color', c, c, c, s.color === c);
      h += SEP;
      for (const k of Object.keys(STICKER_SIZES)) h += btn('st-size', { S: '小', M: '中', L: '大' }[k], '贴纸尺寸', s.size === k, k);
      h += SEP + btn('delete', '删除', '删除（Delete）');
    } else if (kind === 'range') {
      const rg = singleSelected('range');
      h += '<span class="cl">范围</span>';
      for (const c of RANGE_COLORS) h += swatch('range-color', c, hexA(c, 0.35), c, rg.color === c);
      h += SEP + btn('range-export', '导出画布', '只导出这个范围的画布 PNG（含压线的节点、贴纸、注释，不含压线的连线）', false, 'canvas');
      h += btn('range-export', '导出框架', '只导出这个范围的框架透明 PNG（含压线的节点、贴纸、注释，不含压线的连线）', false, 'frame');
      h += SEP + btn('delete', '删除', '删除（Delete）');
    } else if (kind === 'anchor') {
      h += '<span class="cl">锚点</span>';
      h += btn('anchor-goto', '居中', '把画布中心移到锚点');
      h += SEP + btn('delete', '删除', '删除锚点（Delete）');
    } else if (kind === 'partial') {
      h += '<span class="cl">部分导出</span>';
      h += btn('partial-export', '画布导出', '导出划定区域内的画布 PNG', false, 'canvas');
      h += btn('partial-export', '框架导出', '导出划定区域内的框架透明 PNG', false, 'frame');
      h += SEP + btn('partial-cancel', '取消', '取消本次部分导出');
    } else if (kind === 'multi') {
      h += `<span class="cl">已选 ${ui.sel.size} 项</span>`;
      h += SEP + btn('delete', '删除所选', '删除（Delete）');
    }
    ctxBar.innerHTML = h;
    ctxBar.hidden = !kind;
    positionCtx();
  }

  function selectionBounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y, w, h) => {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
    };
    for (const id of ui.sel) {
      if (nodeById.has(id)) {
        const n = nodeById.get(id);
        const r = nodeRect(n);
        add(r.x, r.y, r.w, r.h);
        if (isExpanded(n)) {
          const L = descLayout(n);
          add(L.x, L.y, L.w, L.h);
        }
      } else if (linkById.has(id)) {
        const r = routes.get(id);
        if (r) for (const p of r.pts) add(p.x, p.y, 0, 0);
      } else if (stickerById.has(id)) {
        const s = stickerById.get(id);
        const rad = stickerR(s);
        add(s.x - rad, s.y - rad, rad * 2, rad * 2);
      } else if (rangeById.has(id)) {
        const rg = rangeById.get(id);
        // 范围可能很大，工具条贴着它的上边缘
        add(rg.x * G, rg.y * G, rg.w * G, 0);
      } else if (id === ANCHOR_ID && doc.anchor) {
        add(doc.anchor.x * G - 10, doc.anchor.y * G - 28, 20, 28);
      }
    }
    if (ui.partialRect) {
      const rc = ui.partialRect;
      add(rc.x * G, rc.y * G, rc.w * G, 0);
    }
    return x0 === Infinity ? null : { x0, y0, x1, y1 };
  }

  function positionCtx() {
    if (ctxBar.hidden) return;
    const b = selectionBounds();
    if (!b) { ctxBar.hidden = true; return; }
    const busy = drag && ['move', 'resize', 'rangeResize', 'pan', 'newSticker', 'linkDrag', 'anchorMove', 'partialNew'].includes(drag.type);
    ctxBar.style.visibility = busy ? 'hidden' : '';
    const tl = toScreen(b.x0, b.y0), br = toScreen(b.x1, b.y1);
    const bw = ctxBar.offsetWidth, bh = ctxBar.offsetHeight;
    const left = clamp((tl.x + br.x) / 2 - bw / 2, 6, Math.max(6, W - bw - 6));
    let top = tl.y - bh - 12;
    if (top < 6) top = br.y + 12;
    if (top + bh > H - 6) top = Math.max(6, H - bh - 6);
    ctxBar.style.left = left + 'px';
    ctxBar.style.top = top + 'px';
  }

  function onCtxAction(act, val) {
    commitEdit();
    const n = singleSelected('node'), l = singleSelected('link'), s = singleSelected('sticker'), rg = singleSelected('range');
    switch (act) {
      case 'node-edit': if (n) startEdit('title', n.id); return;
      case 'node-desc':
        if (!n) return;
        if (ui.expanded === n.id) { ui.expanded = null; refreshCtx(); requestRender(); }
        else { ui.expanded = n.id; startEdit('desc', n.id); }
        return;
      case 'node-pin': if (n) { n.pinned = !n.pinned; rerouteAll(); commit(); } return;
      case 'node-color': if (n) { n.color = val; commit(); } return;
      case 'link-style': if (l) { l.style = val; commit(); } return;
      case 'link-arrow': if (l) { l.arrow = val; commit(); } return;
      case 'link-label': if (l) startEdit('label', l.id); return;
      case 'link-side': if (l) { l.labelSide = l.labelSide === val ? 'auto' : val; commit(); } return;
      case 'range-color': if (rg) { rg.color = val; rangeColor = val; commit(); } return;
      case 'range-export': {
        if (!rg) return;
        const scope = rangeScope(rg);
        if (val === 'frame') exportPngCanvas(renderFrame(3, scope).canvas, `思维导图-范围框架-${stamp()}.png`);
        else exportPngCanvas(renderDiagram(2, scope).canvas, `思维导图-范围画布-${stamp()}.png`);
        return;
      }
      case 'partial-export': {
        if (!ui.partialRect) return;
        const scope = partialScope(ui.partialRect);
        ui.partialRect = null;
        if (val === 'frame') exportPngCanvas(renderFrame(3, scope).canvas, `思维导图-部分框架-${stamp()}.png`);
        else exportPngCanvas(renderDiagram(2, scope).canvas, `思维导图-部分画布-${stamp()}.png`);
        refreshCtx();
        requestRender();
        return;
      }
      case 'partial-cancel':
        ui.partialRect = null;
        refreshCtx();
        requestRender();
        return;
      case 'anchor-goto':
        centerOnAnchor();
        return;
      case 'link-route': {
        if (!l) return;
        const r = routes.get(l.id);
        if (!r || r.alts.length < 2) return;
        const i = Math.max(0, r.alts.indexOf(r.chosen));
        chooseRoute(l, r.alts[(i + Number(val) + r.alts.length) % r.alts.length]);
        return;
      }
      case 'link-auto': if (l) { l.sides = null; routeOne(l); commit(); } return;
      case 'st-edit': if (s) startEdit('sticker', s.id); return;
      case 'st-color': if (s) { s.color = val; commit(); } return;
      case 'st-size': if (s) { s.size = val; commit(); } return;
      case 'delete': deleteSelection(); return;
      default:
    }
  }

  function chooseRoute(l, cand) {
    l.sides = cand.key;
    routeOne(l);
    commit();
  }

  // ---------- 增删 ----------
  function createLink(fromId, toId) {
    if (fromId === toId || !nodeById.has(fromId) || !nodeById.has(toId)) return;
    const l = { id: uid('l'), from: fromId, to: toId, style: 'thin', arrow: 'none', label: '', labelSide: 'auto', sides: null };
    doc.links.push(l);
    reindex();
    routeOne(l);
    ui.sel = new Set([l.id]);
    onSelChange();
    commit();
    const r = routes.get(l.id);
    if (r && r.alts.length > 1) toast(`已建立连线：共有 ${r.alts.length} 条可选路线，点画布上的虚线或用工具条切换`);
    else toast('已建立连线');
  }

  function deleteSelection() {
    if (!ui.sel.size) return;
    const ids = new Set(ui.sel);
    if (ids.has(ANCHOR_ID)) {
      doc.anchor = null;
      ids.delete(ANCHOR_ID);
      if (!ids.size) {
        ui.sel = new Set();
        onSelChange();
        commit();
        toast('已删除锚点');
        return;
      }
    }
    const subtree = withDescendants([...ids].filter((id) => nodeById.has(id)));
    const extra = [...subtree].filter((id) => !ids.has(id)).length;
    for (const id of subtree) ids.add(id);
    if (extra) toast(`已一并删除 ${extra} 个下级节点（可撤销）`);
    doc.nodes = doc.nodes.filter((n) => !ids.has(n.id));
    const alive = new Set(doc.nodes.map((n) => n.id));
    doc.links = doc.links.filter((l) => !ids.has(l.id) && alive.has(l.from) && alive.has(l.to));
    doc.stickers = doc.stickers.filter((s) => !ids.has(s.id));
    doc.ranges = doc.ranges.filter((r) => !ids.has(r.id));
    reindex();
    ui.sel = new Set();
    ui.expanded = null;
    rerouteAll();
    onSelChange();
    commit();
  }

  // ---------- 文字编辑浮层 ----------
  function editTarget(e) {
    if (!e) return null;
    if (e.type === 'title' || e.type === 'desc') return nodeById.get(e.id) || null;
    if (e.type === 'label') return linkById.get(e.id) || null;
    if (e.type === 'sticker') return stickerById.get(e.id) || null;
    return null;
  }

  function startEdit(type, id) {
    commitEdit();
    const e = { type, id };
    const t = editTarget(e);
    if (!t) return;
    e.orig = type === 'title' ? t.text : type === 'desc' ? t.desc : type === 'label' ? t.label : t.text;
    ui.editing = e;
    if (type === 'desc') ui.expanded = id;
    editor.className = 'ed-' + type;
    editor.value = e.orig;
    editor.placeholder = { title: '输入节点文字', desc: '输入描述，Ctrl+Enter 完成', label: '输入注释', sticker: `最多 ${STICKER_MAX} 字` }[type];
    editor.hidden = false;
    placeEditor();
    editor.focus();
    if (type === 'desc') editor.setSelectionRange(editor.value.length, editor.value.length);
    else editor.select();
    refreshCtx();
    requestRender();
  }

  function placeEditor() {
    const e = ui.editing;
    if (!e) return;
    const t = editTarget(e);
    if (!t) { commitEdit(true); return; }
    const z = view.z;
    let x, y, w, h, fs, lh, align = 'left', padX, padY;
    if (e.type === 'title') {
      const r = nodeRect(t);
      x = r.x; y = r.y; w = Math.max(r.w, G * 3); h = r.h;
      fs = G * 0.6; lh = G; align = 'center'; padX = G * 0.3;
      const lines = Math.max(1, wrap(editor.value || ' ', w - padX * 2, font(fs)).length);
      padY = Math.max(1, (h - lines * lh) / 2);
    } else if (e.type === 'desc') {
      const L = descLayout(t);
      // 编辑时留出光标位置，避免最小矩形太窄导致输入框内换行
      x = L.x - G * 0.3; y = L.y; w = L.w + G * 0.6; h = L.h;
      fs = L.fs; lh = L.lh; padX = L.padX + G * 0.3; padY = L.padY;
    } else if (e.type === 'label') {
      const r = routes.get(t.id);
      if (!r) return;
      const lb = placeLabel(editor.value || '输入注释', r.pts, [], doc.nodes.map(nodeRect), t.labelSide);
      fs = lb.fs; lh = fs * 1.3; padX = 4; padY = 2;
      w = Math.max(G * 5, lb.w + G);
      h = lh + padY * 2 + 3;
      y = lb.y + lb.h / 2 - h / 2;
      if (lb.side === 'right') { x = lb.x - padX - 1.5; align = 'left'; }
      else if (lb.side === 'left') { x = lb.x + lb.w - w + padX + 1.5; align = 'right'; }
      else { x = lb.x + lb.w / 2 - w / 2; align = 'center'; }
    } else {
      const r = stickerR(t);
      fs = Math.max(r * 0.5, G * 0.45); lh = fs * 1.3;
      w = Math.max(r * 2, fs * (STICKER_MAX + 1.5)); h = lh + 8;
      x = t.x - w / 2; y = t.y - h / 2; align = 'center'; padX = 4; padY = 4;
    }
    const s = toScreen(x, y);
    Object.assign(editor.style, {
      left: s.x + 'px',
      top: s.y + 'px',
      width: w * z + 'px',
      height: h * z + 'px',
      fontSize: fs * z + 'px',
      lineHeight: lh * z + 'px',
      textAlign: align,
      padding: `${padY * z}px ${padX * z}px`,
    });
  }

  function commitEdit(cancel) {
    const e = ui.editing;
    if (!e) return;
    ui.editing = null;
    const val = editor.value;
    editor.hidden = true;
    const t = editTarget(e);
    if (t) {
      if (e.type === 'title') t.text = cancel ? e.orig : val.replace(/\s+$/, '');
      else if (e.type === 'desc') t.desc = cancel ? e.orig : val.replace(/\s+$/, '');
      else if (e.type === 'label') t.label = cancel ? e.orig : val.replace(/\s*\n\s*/g, ' ').trim();
      else t.text = cancel ? e.orig : [...val.replace(/\s*\n\s*/g, '').trim()].slice(0, STICKER_MAX).join('');
      if (e.type === 'desc') rerouteAll();
    }
    commit();
  }

  editor.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    const e = ui.editing;
    if (!e || composing || ev.isComposing) return;
    if (ev.key === 'Escape') { ev.preventDefault(); commitEdit(true); return; }
    if (ev.key === 'Enter') {
      if (e.type === 'desc') {
        if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); commitEdit(); }
      } else if (!ev.shiftKey || e.type !== 'title') {
        ev.preventDefault();
        commitEdit();
      }
    }
  });
  editor.addEventListener('compositionstart', () => { composing = true; });
  editor.addEventListener('compositionend', () => { composing = false; onEditorInput(); });
  editor.addEventListener('input', () => { if (!composing) onEditorInput(); });
  editor.addEventListener('blur', () => { if (ui.editing) commitEdit(); });

  function onEditorInput() {
    const e = ui.editing;
    if (!e) return;
    if (e.type === 'sticker') {
      const chars = [...editor.value.replace(/\n/g, '')];
      if (chars.length > STICKER_MAX) editor.value = chars.slice(0, STICKER_MAX).join('');
    }
    if (e.type === 'desc') {
      const t = editTarget(e);
      if (t) t.desc = editor.value;
    }
    placeEditor();
    requestRender();
  }

  // ---------- 指针交互 ----------
  function localPt(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function hint(msg) {
    const el = $('hint');
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function cancelModes() {
    ui.creating = null;
    ui.rangeMode = false;
    ui.anchorMode = false;
    ui.partialExport = false;
    hint('');
  }

  function startRangeMode() {
    commitEdit();
    cancelModes();
    ui.partialRect = null;
    clearSel();
    ui.rangeMode = true;
    hint('在画布上按住拖出范围方框（沿格点），松开完成；Esc 取消');
    canvas.style.cursor = 'crosshair';
    requestRender();
  }

  function startAnchorMode() {
    commitEdit();
    cancelModes();
    ui.partialRect = null;
    clearSel();
    ui.anchorMode = true;
    hint(doc.anchor
      ? '点击空白格点移动锚点（不能放在节点、连线、贴纸上）；Esc 取消'
      : '点击空白格点插入图钉锚点；重新打开文件时画布以此为中心；Esc 取消');
    canvas.style.cursor = 'crosshair';
    requestRender();
  }

  function startPartialExport() {
    commitEdit();
    cancelModes();
    ui.partialRect = null;
    clearSel();
    ui.partialExport = true;
    hint('按住拖出要导出的区域（沿格点），松开后选择画布导出或框架导出；Esc 取消');
    canvas.style.cursor = 'crosshair';
    requestRender();
  }

  function placeAnchorAt(gx, gy) {
    const why = gridOccupied(gx, gy);
    if (why) {
      toast(`锚点只能插在节点、连线、贴纸以外的格点上（此处有${why}）`);
      return false;
    }
    doc.anchor = { x: gx, y: gy };
    ui.anchorMode = false;
    hint('');
    selectOnly(ANCHOR_ID);
    commit();
    toast('已设定锚点：下次打开文件将以此为中心');
    return true;
  }

  function onDown(e) {
    // 阻止浏览器默认的移焦点行为，否则在按下时弹出的输入框会立刻失焦关闭
    e.preventDefault();
    if (ui.editing) commitEdit();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    closeMenus();
    const p = localPt(e);
    const w = toWorld(p.x, p.y);
    ui.pointerW = w;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* 某些宿主不支持 */ }

    if (e.button === 1 || e.button === 2) {
      drag = { type: 'pan', sx: p.x, sy: p.y, ox: view.ox, oy: view.oy, moved: true };
      return;
    }

    const now = performance.now();
    const isDbl = !!lastDown && now - lastDown.t < 380 && Math.hypot(p.x - lastDown.x, p.y - lastDown.y) < 8;
    lastDown = isDbl ? null : { t: now, x: p.x, y: p.y };
    const hit = hitTest(p, w);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;

    if (ui.rangeMode || ui.partialExport) {
      const g = gridPt(w);
      drag = { type: ui.partialExport ? 'partialNew' : 'rangeNew', a: g, b: g };
      requestRender();
      return;
    }

    if (ui.anchorMode) {
      const g = gridPt(w);
      placeAnchorAt(g.gx, g.gy);
      return;
    }

    if (ui.creating) {
      if (ui.creating.parent) {
        // 子节点：单击确认跟随鼠标的默认方框，按住拖动则自由铺开
        const c = cellOf(w);
        followChildPreview(p, c);
        drag = { type: 'create', anchor: c, cur: c, fromDbl: false, parent: ui.creating.parent, preview: rectFromCells(ui.creating.anchor, ui.creating.cur) };
      } else {
        drag = { type: 'create', anchor: ui.creating.anchor, cur: cellOf(w), fromDbl: false };
      }
      return;
    }

    if (isDbl) {
      if (hit.type === 'empty') {
        const c = cellOf(w);
        clearSel();
        ui.creating = { anchor: c, cur: c };
        drag = { type: 'create', anchor: c, cur: c, fromDbl: true };
        hint('拖动铺开节点框，松开完成；也可移动鼠标后单击确定。Esc 取消');
        requestRender();
        return;
      }
      if (hit.type === 'node') { selectOnly(hit.node.id); startEdit('title', hit.node.id); return; }
      if (hit.type === 'desc') { startEdit('desc', hit.node.id); return; }
      if (hit.type === 'link') { selectOnly(hit.link.id); startEdit('label', hit.link.id); return; }
      if (hit.type === 'sticker') { selectOnly(hit.sticker.id); startEdit('sticker', hit.sticker.id); return; }
    }

    switch (hit.type) {
      case 'tree':
        lastDown = null;
        onTreeButton(hit.button, p);
        break;
      case 'resize':
        drag = { type: 'resize', id: hit.node.id, ow: hit.node.w, oh: hit.node.h, changed: false };
        break;
      case 'rangeResize':
        drag = { type: 'rangeResize', id: hit.range.id, changed: false };
        break;
      case 'connector':
        drag = { type: 'linkDrag', from: hit.node.id, side: hit.side, cur: w, target: null };
        requestRender();
        break;
      case 'route':
        chooseRoute(hit.link, hit.cand);
        break;
      case 'desc':
        if (!ui.sel.has(hit.node.id)) selectOnly(hit.node.id);
        ui.expanded = hit.node.id;
        startEdit('desc', hit.node.id);
        break;
      case 'anchor':
        if (additive) toggleSel(ANCHOR_ID);
        else if (!ui.sel.has(ANCHOR_ID)) selectOnly(ANCHOR_ID);
        if (!ui.sel.has(ANCHOR_ID) || !doc.anchor) break;
        drag = { type: 'anchorMove', start: gridPt(w), orig: { x: doc.anchor.x, y: doc.anchor.y }, moved: false };
        break;
      case 'sticker':
      case 'range':
      case 'node': {
        const id = hit.type === 'node' ? hit.node.id : hit.type === 'range' ? hit.range.id : hit.sticker.id;
        if (additive) toggleSel(id);
        else if (!ui.sel.has(id)) selectOnly(id);
        if (!ui.sel.has(id)) break;
        // 拖动节点时其下级节点（含已收起的）一起移动
        const movingNodes = [...withDescendants([...ui.sel].filter((k) => nodeById.has(k)))];
        drag = {
          type: 'move', start: w, moved: false, clickId: id, clickType: hit.type, additive, dx: 0, dy: 0,
          nodes: movingNodes.map((k) => ({ id: k, x: nodeById.get(k).x, y: nodeById.get(k).y })),
          stickers: [...ui.sel].filter((k) => stickerById.has(k)).map((k) => ({ id: k, x: stickerById.get(k).x, y: stickerById.get(k).y })),
          ranges: [...ui.sel].filter((k) => rangeById.has(k)).map((k) => ({ id: k, x: rangeById.get(k).x, y: rangeById.get(k).y })),
        };
        break;
      }
      case 'link':
        if (additive) toggleSel(hit.link.id);
        else selectOnly(hit.link.id);
        break;
      default:
        if (e.shiftKey) drag = { type: 'marquee', a: w, b: w };
        else drag = { type: 'pan', sx: p.x, sy: p.y, ox: view.ox, oy: view.oy, moved: false };
    }
  }

  // 子节点默认方框：鼠标离开 + 按钮一段距离后跟随鼠标所在格子
  function followChildPreview(p, c) {
    const cr = ui.creating;
    const o = cr.origin;
    if (!cr.follow && o && Math.hypot(p.x - o.x, p.y - o.y) <= 24) return;
    cr.follow = true;
    if (c.cx === cr.anchor.cx && c.cy === cr.anchor.cy) return;
    cr.anchor = c;
    cr.cur = { cx: c.cx + 3, cy: c.cy + 1 };
    requestRender();
  }

  // 鼠标移向节点右侧的 + / − 按钮时，仍视为悬停在该节点上
  function nodeNearButtons(w) {
    const z = view.z;
    for (let i = doc.nodes.length - 1; i >= 0; i--) {
      const n = doc.nodes[i];
      if (hiddenIds.has(n.id)) continue;
      const r = nodeRect(n);
      if (w.x >= r.x + r.w && w.x <= r.x + r.w + 36 / z && w.y >= r.y - 10 / z && w.y <= r.y + Math.max(r.h, G * 0.5 + 30 / z)) return n;
    }
    return null;
  }

  function updateHover(p, w) {
    const prev = ui.hoverNode;
    const n = nodeAt(w, 10 / view.z) || nodeNearButtons(w);
    ui.hoverNode = n ? n.id : null;
    const hit = hitTest(p, w);
    const cur = {
      tree: 'pointer', resize: 'nwse-resize', rangeResize: 'nwse-resize', connector: 'crosshair', node: 'move', sticker: 'grab',
      link: 'pointer', route: 'pointer', desc: 'text', range: 'move', anchor: 'grab',
    }[hit.type];
    canvas.style.cursor = ui.creating || ui.rangeMode || ui.anchorMode || ui.partialExport ? 'crosshair' : cur || 'default';
    if (prev !== ui.hoverNode) requestRender();
  }

  function onMove(e) {
    const p = localPt(e);
    const w = toWorld(p.x, p.y);
    ui.pointerW = w;
    if (!drag) {
      if (e.target !== canvas) return;
      if (ui.creating && ui.creating.parent) {
        followChildPreview(p, cellOf(w));
      } else if (ui.creating) {
        const c = cellOf(w);
        if (c.cx !== ui.creating.cur.cx || c.cy !== ui.creating.cur.cy) { ui.creating.cur = c; requestRender(); }
      }
      updateHover(p, w);
      return;
    }
    switch (drag.type) {
      case 'pan': {
        const dx = p.x - drag.sx, dy = p.y - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) < 3) return;
        drag.moved = true;
        view.ox = drag.ox + dx;
        view.oy = drag.oy + dy;
        canvas.style.cursor = 'grabbing';
        requestRender();
        break;
      }
      case 'create': {
        const c = cellOf(w);
        c.cx = clamp(c.cx, drag.anchor.cx - MAX_CELLS + 1, drag.anchor.cx + MAX_CELLS - 1);
        c.cy = clamp(c.cy, drag.anchor.cy - MAX_CELLS + 1, drag.anchor.cy + MAX_CELLS - 1);
        drag.cur = c;
        if (ui.creating) ui.creating.cur = c;
        requestRender();
        break;
      }
      case 'move': {
        const dxw = w.x - drag.start.x, dyw = w.y - drag.start.y;
        if (!drag.moved && Math.hypot(dxw, dyw) * view.z < 4) return;
        drag.moved = true;
        canvas.style.cursor = 'grabbing';
        if (drag.nodes.length || drag.ranges.length) {
          const dx = Math.round(dxw / G), dy = Math.round(dyw / G);
          if (dx === drag.dx && dy === drag.dy) return;
          drag.dx = dx; drag.dy = dy;
          for (const o of drag.nodes) { const n = nodeById.get(o.id); n.x = o.x + dx; n.y = o.y + dy; }
          for (const o of drag.stickers) { const s = stickerById.get(o.id); s.x = o.x + dx * G; s.y = o.y + dy * G; }
          for (const o of drag.ranges) { const rg = rangeById.get(o.id); rg.x = o.x + dx; rg.y = o.y + dy; }
          if (drag.nodes.length) rerouteFor(new Set(drag.nodes.map((o) => o.id)), true);
        } else {
          for (const o of drag.stickers) { const s = stickerById.get(o.id); s.x = o.x + dxw; s.y = o.y + dyw; }
        }
        requestRender();
        break;
      }
      case 'resize': {
        const n = nodeById.get(drag.id);
        if (!n) return;
        const nw = clamp(Math.round(w.x / G) - n.x, 1, MAX_CELLS);
        const nh = clamp(Math.round(w.y / G) - n.y, 1, MAX_CELLS);
        if (nw === n.w && nh === n.h) return;
        n.w = nw; n.h = nh;
        drag.changed = true;
        rerouteFor(new Set([n.id]), true);
        requestRender();
        break;
      }
      case 'rangeResize': {
        const rg = rangeById.get(drag.id);
        if (!rg) return;
        const nw = Math.max(1, Math.round(w.x / G) - rg.x);
        const nh = Math.max(1, Math.round(w.y / G) - rg.y);
        if (nw === rg.w && nh === rg.h) return;
        rg.w = nw; rg.h = nh;
        drag.changed = true;
        requestRender();
        break;
      }
      case 'rangeNew':
      case 'partialNew': {
        const g = gridPt(w);
        if (g.gx === drag.b.gx && g.gy === drag.b.gy) return;
        drag.b = g;
        requestRender();
        break;
      }
      case 'anchorMove': {
        const g = gridPt(w);
        if (!drag.moved && g.gx === drag.start.gx && g.gy === drag.start.gy) return;
        drag.moved = true;
        doc.anchor = { x: g.gx, y: g.gy };
        canvas.style.cursor = 'grabbing';
        requestRender();
        break;
      }
      case 'linkDrag': {
        drag.cur = w;
        const t = nodeAt(w);
        drag.target = t && t.id !== drag.from ? t.id : null;
        requestRender();
        break;
      }
      case 'marquee':
        drag.b = w;
        requestRender();
        break;
      case 'newSticker':
        drag.sticker.x = w.x;
        drag.sticker.y = w.y;
        tray.classList.toggle('drop', overTray(e));
        requestRender();
        break;
      default:
    }
  }

  function overTray(e) {
    const r = tray.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  function onUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    canvas.style.cursor = '';
    switch (d.type) {
      case 'pan':
        if (!d.moved) {
          clearSel();
          ui.expanded = null;
          if (ui.partialRect) { ui.partialRect = null; refreshCtx(); }
        }
        saveViewSoon();
        break;
      case 'create': {
        const same = d.anchor.cx === d.cur.cx && d.anchor.cy === d.cur.cy;
        if (d.fromDbl && same) break; // 保持待铺开状态，等待下一次点击或拖动
        let r = rectFromCells(d.anchor, d.cur);
        if (same && d.preview) {
          r = d.preview;
        } else if (same) {
          r = [{ w: 4, h: 2 }, { w: 2, h: 1 }, { w: 1, h: 1 }]
            .map((s) => ({ x: d.anchor.cx, y: d.anchor.cy, w: s.w, h: s.h }))
            .find((c) => !overlapsAny(c)) || r;
        }
        if (overlapsAny(r)) {
          toast('该区域与已有节点重叠，请换个位置');
          if (!d.parent) cancelModes();
          break;
        }
        cancelModes();
        const parent = d.parent && nodeById.get(d.parent);
        const n = {
          id: uid('n'), x: r.x, y: r.y, w: r.w, h: r.h, text: '', desc: '',
          color: parent ? parent.color : 'default', pinned: false,
          parent: parent ? parent.id : null, collapsed: false,
        };
        doc.nodes.push(n);
        if (parent) {
          parent.collapsed = false;
          doc.links.push({ id: uid('l'), from: parent.id, to: n.id, style: 'thin', arrow: 'none', label: '', labelSide: 'auto', sides: null });
        }
        reindex();
        rerouteAll();
        selectOnly(n.id);
        commit();
        startEdit('title', n.id);
        break;
      }
      case 'move':
        if (d.moved) {
          const moving = new Set(d.nodes.map((o) => o.id));
          const clash = d.nodes.some((o) => isVisible(nodeById.get(o.id)) && overlapsAny(nodeById.get(o.id), moving));
          if (clash) {
            for (const o of d.nodes) { const n = nodeById.get(o.id); n.x = o.x; n.y = o.y; }
            for (const o of d.stickers) { const s = stickerById.get(o.id); s.x = o.x; s.y = o.y; }
            for (const o of d.ranges) { const rg = rangeById.get(o.id); rg.x = o.x; rg.y = o.y; }
            toast('目标位置已有节点，已撤回移动');
          }
          rerouteAll();
          commit();
        } else if (!d.additive) {
          selectOnly(d.clickId);
          if (d.clickType === 'node') {
            ui.expanded = d.clickId;
            refreshCtx();
          }
        }
        break;
      case 'resize':
        if (d.changed) {
          const n = nodeById.get(d.id);
          if (n && overlapsAny(n, new Set([n.id]))) {
            n.w = d.ow; n.h = d.oh;
            toast('尺寸与其他节点重叠，已撤回');
          }
          rerouteAll();
          commit();
        }
        break;
      case 'rangeResize':
        if (d.changed) commit();
        break;
      case 'rangeNew': {
        cancelModes();
        if (d.a.gx === d.b.gx || d.a.gy === d.b.gy) {
          toast('请按住拖出一个方框来框定范围');
          break;
        }
        const rg = { id: uid('r'), ...rangeFromPts(d.a, d.b), color: rangeColor };
        doc.ranges.push(rg);
        reindex();
        selectOnly(rg.id);
        commit();
        toast('已框定范围：工具条里可换颜色，拖动边缘移动，右下角方块改大小');
        break;
      }
      case 'partialNew': {
        cancelModes();
        if (d.a.gx === d.b.gx || d.a.gy === d.b.gy) {
          toast('请按住拖出一个方框来划定导出区域');
          break;
        }
        ui.partialRect = rangeFromPts(d.a, d.b);
        clearSel();
        refreshCtx();
        toast('已划定导出区域：在工具条选择画布导出或框架导出');
        break;
      }
      case 'anchorMove': {
        if (!d.moved) {
          if (!d.additive) selectOnly(ANCHOR_ID);
          break;
        }
        const why = gridOccupied(doc.anchor.x, doc.anchor.y);
        if (why) {
          doc.anchor = { x: d.orig.x, y: d.orig.y };
          toast(`锚点只能插在节点、连线、贴纸以外的格点上（此处有${why}），已撤回`);
        }
        commit();
        break;
      }
      case 'linkDrag':
        if (d.target) createLink(d.from, d.target);
        break;
      case 'marquee': {
        const x = Math.min(d.a.x, d.b.x), y = Math.min(d.a.y, d.b.y);
        const w = Math.abs(d.a.x - d.b.x), h = Math.abs(d.a.y - d.b.y);
        const box = { x, y, w, h };
        for (const n of visibleNodes()) if (rectsOverlap(box, nodeRect(n))) ui.sel.add(n.id);
        for (const s of doc.stickers) if (inRect(s, x, y, w, h)) ui.sel.add(s.id);
        for (const rg of doc.ranges) {
          if (rg.x * G >= x && rg.y * G >= y && (rg.x + rg.w) * G <= x + w && (rg.y + rg.h) * G <= y + h) ui.sel.add(rg.id);
        }
        onSelChange();
        break;
      }
      case 'newSticker':
        {
          const under = document.elementFromPoint(e.clientX, e.clientY);
          const onTray = overTray(e);
          tray.classList.remove('drop');
          if (e.type === 'pointercancel') break;
          if (onTray) {
            // 在贴纸堆里单击某个颜色：选中它，并给它写预设文字
            if (under && under.closest && under.closest('.tray-dot')) selectTrayColor(d.sticker.color, true);
            break;
          }
        }
        doc.stickers.push(d.sticker);
        reindex();
        selectOnly(d.sticker.id);
        commit();
        if (!d.sticker.text) startEdit('sticker', d.sticker.id);
        break;
      default:
    }
    requestRender();
  }

  function zoomAt(p, z) {
    z = clamp(z, 0.2, 4);
    const w = toWorld(p.x, p.y);
    view.z = z;
    view.ox = p.x - w.x * z;
    view.oy = p.y - w.y * z;
    saveViewSoon();
    requestRender();
  }

  function onWheel(e) {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const k = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015));
    zoomAt(localPt(e), view.z * k);
  }

  function fitView() {
    const b = contentBounds(false);
    if (!b) {
      view.z = 1; view.ox = W / 2; view.oy = H / 2;
    } else {
      const pad = 60;
      const z = clamp(Math.min((W - pad * 2) / (b.x1 - b.x0 || 1), (H - pad * 2) / (b.y1 - b.y0 || 1)), 0.2, 1.6);
      view.z = z;
      view.ox = W / 2 - ((b.x0 + b.x1) / 2) * z;
      view.oy = H / 2 - ((b.y0 + b.y1) / 2) * z;
    }
    saveViewSoon();
    requestRender();
  }

  // ---------- 贴纸托盘 ----------
  // 每种颜色的贴纸堆各有一段预设文字：从该堆撕下的每张都带这段文字；撕下后再改只影响那一张
  const PRESET_KEY = 'grid-mindmap:sticker-presets';
  let stickerPresets = {};
  let trayColor = STICKER_COLORS[0];

  const presetOf = (color) => stickerPresets[color] || '';

  function savePresets() {
    try { localStorage.setItem(PRESET_KEY, JSON.stringify({ presets: stickerPresets, color: trayColor })); } catch (_) { /* 忽略 */ }
  }

  function refreshTray() {
    const n = Object.values(stickerPresets).filter(Boolean).length;
    tray.querySelector('.tray-label').textContent = n ? `贴纸·${n}` : '贴纸';
    tray.classList.toggle('has-text', n > 0);
    tray.querySelectorAll('.tray-dot').forEach((d) => {
      const t = presetOf(d.dataset.color);
      d.textContent = [...t].slice(0, 2).join('');
      d.classList.toggle('on', d.dataset.color === trayColor);
      d.classList.toggle('has-text', !!t);
      d.title = (t ? `「${t}」` : '空白贴纸') + '：按住拖到画布上；单击选中后可在上方改字';
    });
    const input = $('trayText');
    if (input && document.activeElement !== input) input.value = presetOf(trayColor);
    if (input) input.style.boxShadow = `inset 3px 0 0 ${trayColor}`;
  }

  function setStickerPreset(text) {
    const t = [...String(text || '').replace(/\s+/g, '')].slice(0, STICKER_MAX).join('');
    if (t) stickerPresets[trayColor] = t;
    else delete stickerPresets[trayColor];
    savePresets();
    refreshTray();
  }

  function selectTrayColor(color, focus) {
    trayColor = color;
    savePresets();
    const input = $('trayText');
    input.value = presetOf(color);
    refreshTray();
    if (focus) { input.focus(); input.select(); }
  }

  function buildTray() {
    const list = tray.querySelector('.tray-list');
    const input = $('trayText');
    list.innerHTML = STICKER_COLORS.map((c) => `<span class="tray-dot" data-color="${c}" style="background:${c};color:${textColorOn(c)}"></span>`).join('');

    let trayComposing = false;
    const syncInput = () => {
      if (trayComposing) return;
      const chars = [...input.value.replace(/\s+/g, '')];
      if (chars.length > STICKER_MAX) input.value = chars.slice(0, STICKER_MAX).join('');
      setStickerPreset(input.value);
    };
    input.addEventListener('compositionstart', () => { trayComposing = true; });
    input.addEventListener('compositionend', () => { trayComposing = false; syncInput(); });
    input.addEventListener('input', syncInput);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Escape') input.blur();
    });
    tray.querySelector('.tray-clear').addEventListener('click', () => {
      input.value = '';
      setStickerPreset('');
    });
    try {
      const saved = JSON.parse(localStorage.getItem(PRESET_KEY) || 'null');
      if (saved && saved.presets && typeof saved.presets === 'object') {
        for (const c of STICKER_COLORS) if (typeof saved.presets[c] === 'string' && saved.presets[c]) stickerPresets[c] = saved.presets[c].slice(0, 32);
      }
      if (saved && STICKER_COLORS.includes(saved.color)) trayColor = saved.color;
    } catch (_) { /* 忽略 */ }
    input.value = presetOf(trayColor);
    refreshTray();

    list.addEventListener('pointerdown', (e) => {
      const dot = e.target.closest('.tray-dot');
      if (!dot) return;
      e.preventDefault();
      commitEdit();
      cancelModes();
      const p = localPt(e);
      const w = toWorld(p.x, p.y);
      drag = { type: 'newSticker', sticker: { id: uid('s'), x: w.x, y: w.y, size: 'M', color: dot.dataset.color, text: presetOf(dot.dataset.color) } };
      try { dot.setPointerCapture(e.pointerId); } catch (_) { /* 忽略 */ }
      requestRender();
    });
  }

  // ---------- 导出 ----------
  function contentBounds(exporting) {
    layoutLabels();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y, w, h) => {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
    };
    for (const rg of doc.ranges) add(rg.x * G - 2.2, rg.y * G - 2.2, rg.w * G + 4.4, rg.h * G + 4.4);
    for (const n of visibleNodes()) {
      const r = nodeRect(n);
      add(r.x, r.y, r.w, r.h);
      if (isExpanded(n, exporting)) {
        const L = descLayout(n);
        add(L.x, L.y, L.w, L.h);
      }
    }
    for (const l of doc.links) {
      const r = routes.get(l.id);
      if (!r) continue;
      for (const p of r.pts) add(p.x, p.y, 0, 0);
      const lb = labelLayout(l, r);
      if (lb) add(lb.x, lb.y, lb.w, lb.h);
    }
    for (const s of doc.stickers) {
      const rad = stickerR(s);
      add(s.x - rad, s.y - rad, rad * 2, rad * 2);
    }
    return x0 === Infinity ? null : { x0, y0, x1, y1 };
  }

  // 只导出某个矩形区域：与区域相交（含压线）的节点方框、描述框、贴纸整体保留；
  // 连线只保留整条都在区域内的（压线的连线不导出），注释随连线保留
  function rangeScope(rg, opts) {
    layoutLabels();
    const R = { x: rg.x * G, y: rg.y * G, w: rg.w * G, h: rg.h * G };
    const only = { nodes: new Set(), links: new Set(), stickers: new Set() };
    let x0 = R.x - 2.2, y0 = R.y - 2.2, x1 = R.x + R.w + 2.2, y1 = R.y + R.h + 2.2;
    const add = (x, y, w, h) => {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
    };
    for (const n of visibleNodes()) {
      const r = nodeRect(n);
      if (!rectsOverlap(r, R)) continue;
      only.nodes.add(n.id);
      add(r.x, r.y, r.w, r.h);
      if (isExpanded(n, true)) {
        const L = descLayout(n);
        add(L.x, L.y, L.w, L.h);
      }
    }
    for (const l of doc.links) {
      const r = routes.get(l.id);
      if (!r || !r.pts.every((p) => inRect(p, R.x, R.y, R.w, R.h))) continue;
      only.links.add(l.id);
      const lb = labelLayout(l, r);
      if (lb) add(lb.x, lb.y, lb.w, lb.h);
    }
    for (const s of doc.stickers) {
      const rad = stickerR(s);
      const box = { x: s.x - rad, y: s.y - rad, w: rad * 2, h: rad * 2 };
      if (!rectsOverlap(box, R)) continue;
      only.stickers.add(s.id);
      add(box.x, box.y, box.w, box.h);
    }
    const ranges = opts && opts.partial
      ? doc.ranges.filter((r) => rectsOverlap({ x: r.x * G, y: r.y * G, w: r.w * G, h: r.h * G }, R))
      : [rg];
    return { only, ranges, bounds: { x0, y0, x1, y1 } };
  }

  const partialScope = (rg) => rangeScope(rg, { partial: true });

  function exportCanvas(x0, y0, w, h, scale) {
    const s = Math.min(scale, 8000 / w, 8000 / h, Math.sqrt(30e6 / (w * h)));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(w * s));
    cv.height = Math.max(1, Math.ceil(h * s));
    const c = cv.getContext('2d');
    c.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
    return { cv, c, s };
  }

  // 画布导出：带格点底纹与范围底色，四周只比最外侧内容多留一格。
  // scope 来自 rangeScope 时只导出该范围
  function renderDiagram(scale, scope) {
    const b = scope ? scope.bounds : contentBounds(true);
    if (!b) return null;
    const x0 = b.x0 - G, y0 = b.y0 - G, x1 = b.x1 + G, y1 = b.y1 + G;
    const w = x1 - x0, h = y1 - y0;
    const { cv, c } = exportCanvas(x0, y0, w, h, scale);
    c.fillStyle = BG;
    c.fillRect(x0, y0, w, h);
    drawGrid(c, { x0, y0, x1, y1 }, 1);
    if (scope) for (const rg of scope.ranges) drawRange(c, rg, false);
    else drawRanges(c, false);
    drawContent(c, true, false, scope && scope.only);
    return { canvas: cv, w, h };
  }

  // 框架导出：透明底，只有节点框、连线、注释、固定展开的描述框、贴纸和范围边缘；
  // 沿内容边缘抠图并加一圈白色描边
  function renderFrame(scale, scope) {
    const b = scope ? scope.bounds : contentBounds(true);
    if (!b) return null;
    const outline = 3; // 白色描边宽度（世界像素）
    const pad = outline + 2;
    const x0 = b.x0 - pad, y0 = b.y0 - pad, w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2;
    const { cv, c, s } = exportCanvas(x0, y0, w, h, scale);
    if (scope) for (const rg of scope.ranges) drawRange(c, rg, true);
    else drawRanges(c, true);
    drawContent(c, true, true, scope && scope.only);

    const sil = document.createElement('canvas');
    sil.width = cv.width; sil.height = cv.height;
    const sc = sil.getContext('2d');
    sc.drawImage(cv, 0, 0);
    sc.globalCompositeOperation = 'source-in';
    sc.fillStyle = '#ffffff';
    sc.fillRect(0, 0, sil.width, sil.height);

    const out = document.createElement('canvas');
    out.width = cv.width; out.height = cv.height;
    const oc = out.getContext('2d');
    const R = outline * s;
    for (const rad of [R, R * 0.5]) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        oc.drawImage(sil, Math.cos(a) * rad, Math.sin(a) * rad);
      }
    }
    oc.drawImage(cv, 0, 0);
    return { canvas: out, w, h };
  }

  function renderOutlinePages() {
    const PW = 1190, PH = 1684, M = 96;
    const items = [];
    const push = (text, fs, color, indent, gapBefore) => items.push({ text, fs, color, indent: indent || 0, gap: gapBefore || 0 });
    push('思维导图大纲', 44, '#111', 0, 0);
    if (doc.nodes.length) {
      push('节点', 32, '#3b7ddd', 0, 36);
      const walk = (n, depth) => {
        const indent = depth * 48;
        push(['■ ', '└ ', '· '][Math.min(depth, 2)] + (n.text || '(未命名)'), 26 - depth * 2, '#222', indent, depth ? 10 : 18);
        if (n.desc) push(n.desc, 22 - depth, '#555', indent + 40, 6);
        for (const c of childrenOf.get(n.id) || []) walk(c, depth + 1);
      };
      for (const n of doc.nodes) if (!n.parent || !nodeById.has(n.parent)) walk(n, 0);
    }
    if (doc.links.length) {
      push('联系', 32, '#3b7ddd', 0, 36);
      for (const l of doc.links) {
        const a = nodeById.get(l.from), b = nodeById.get(l.to);
        const t = `${(a && a.text) || '(未命名)'}  ${EX.ARROW_SYMBOLS[l.arrow]}  ${(b && b.text) || '(未命名)'}`;
        push(t + (l.label ? `：${l.label}` : '') + `（${EX.STYLE_NAMES[l.style]}）`, 24, '#333', 0, 12);
      }
    }
    const st = doc.stickers.filter((s) => s.text);
    if (st.length) {
      push('贴纸', 32, '#3b7ddd', 0, 36);
      for (const s of st) push('● ' + s.text, 24, '#333', 0, 10);
    }

    const pages = [];
    let c = null, y = 0;
    const newPage = () => {
      const cv = document.createElement('canvas');
      cv.width = PW; cv.height = PH;
      c = cv.getContext('2d');
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, PW, PH);
      c.textBaseline = 'top';
      pages.push(cv);
      y = M;
    };
    newPage();
    for (const it of items) {
      const lh = it.fs * 1.5;
      const lines = wrap(it.text, PW - M * 2 - it.indent, font(it.fs));
      y += it.gap;
      for (const line of lines) {
        if (y + lh > PH - M) newPage();
        c.font = font(it.fs);
        c.fillStyle = it.color;
        c.fillText(line, M + it.indent, y);
        y += lh;
      }
    }
    return pages;
  }

  const stamp = () => {
    const d = new Date();
    const p = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  };

  function ensureContent() {
    if (hasContent()) return true;
    toast('画布还是空的');
    return false;
  }

  function exportPngCanvas(cv, name) {
    cv.toBlob(async (blob) => {
      const buf = new Uint8Array(await blob.arrayBuffer());
      host.exportFile(name, 'image/png', buf);
    }, 'image/png');
  }

  const commands = {
    new() {
      commitEdit();
      if (!hasContent()) return;
      doc = emptyDoc();
      reindex();
      ui.sel = new Set();
      ui.expanded = null;
      rerouteAll();
      onSelChange();
      commit();
      toast('已新建空白画布（可撤销）');
    },
    async open() {
      const text = await host.openFile();
      if (!text) return;
      let d;
      try { d = JSON.parse(text); } catch (_) { return toast('文件不是有效的导图 JSON'); }
      ui.sel = new Set();
      applyDoc(d);
      commit();
      if (!centerOnAnchor()) fitView();
      toast('已打开');
    },
    save() {
      host.exportFile(`思维导图-${stamp()}.mindmap`, 'application/json', JSON.stringify(fullDoc(), null, 2));
    },
    undo, redo,
    exportCsv() {
      if (!ensureContent()) return;
      host.exportFile(`思维导图-${stamp()}.csv`, 'text/csv', EX.csv(doc, G, { linkColor }));
    },
    exportPng() {
      if (!ensureContent()) return;
      exportPngCanvas(renderDiagram(2).canvas, `思维导图-画布-${stamp()}.png`);
    },
    exportFrame() {
      if (!ensureContent()) return;
      const r = renderFrame(3);
      if (!r) return toast('没有可导出的框架内容（节点、连线或范围）');
      exportPngCanvas(r.canvas, `思维导图-框架-${stamp()}.png`);
    },
    rangeMode: startRangeMode,
    anchorMode: startAnchorMode,
    partialExport: startPartialExport,
    exportPdf() {
      if (!ensureContent()) return;
      const r = renderDiagram(2);
      const k = Math.min(1, 14000 / (r.w * 0.75), 14000 / (r.h * 0.75));
      const pages = [{ canvas: r.canvas, pw: r.w * 0.75 * k, ph: r.h * 0.75 * k }];
      if (doc.nodes.length) for (const cv of renderOutlinePages()) pages.push({ canvas: cv, pw: 595.28, ph: 841.89 });
      host.exportFile(`思维导图-画布-${stamp()}.pdf`, 'application/pdf', EX.pdf(pages));
    },
    async copyText() {
      if (!ensureContent()) return;
      const ok = await host.copyText(EX.markdown(doc));
      toast(ok ? '已复制为文本大纲，可直接粘贴给 Kimi / Cursor' : '复制失败');
    },
    zoomIn() { zoomAt({ x: W / 2, y: H / 2 }, view.z * 1.2); },
    zoomOut() { zoomAt({ x: W / 2, y: H / 2 }, view.z / 1.2); },
    fit: fitView,
    help() { $('help').hidden = !$('help').hidden; },
    full() { host.openFullTab(); },
    exportMenu() { $('exportMenu').classList.toggle('open'); },
  };

  function closeMenus() {
    $('exportMenu').classList.remove('open');
  }

  // ---------- 键盘 ----------
  function onKey(e) {
    const tag = e.target && e.target.tagName;
    if (e.target === editor || tag === 'INPUT' || tag === 'TEXTAREA') return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z' && !host.handlesUndo) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && key === 'y' && !host.handlesUndo) { e.preventDefault(); redo(); return; }
    if (mod && key === 'a') {
      e.preventDefault();
      ui.sel = new Set([...visibleNodes().map((n) => n.id), ...doc.stickers.map((s) => s.id), ...doc.ranges.map((r) => r.id)]);
      onSelChange();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
    if (e.key === 'Escape') {
      cancelModes();
      ui.partialRect = null;
      clearSel();
      $('help').hidden = true;
      closeMenus();
      requestRender();
      return;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      const n = singleSelected('node'), l = singleSelected('link'), s = singleSelected('sticker');
      if (n) startEdit('title', n.id);
      else if (l) startEdit('label', l.id);
      else if (s) startEdit('sticker', s.id);
      if (n || l || s) e.preventDefault();
      return;
    }
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (arrows[key] && ui.sel.size) {
      e.preventDefault();
      const [dx, dy] = arrows[key];
      const ids = withDescendants([...ui.sel].filter((id) => nodeById.has(id)));
      const nodes = [...ids].map((id) => nodeById.get(id));
      const blocked = nodes.some((n) => isVisible(n) && overlapsAny({ x: n.x + dx, y: n.y + dy, w: n.w, h: n.h }, ids));
      if (blocked) return toast('目标位置已有节点');
      for (const n of nodes) { n.x += dx; n.y += dy; }
      for (const id of ui.sel) if (stickerById.has(id)) { const s = stickerById.get(id); s.x += dx * G; s.y += dy * G; }
      for (const id of ui.sel) if (rangeById.has(id)) { const rg = rangeById.get(id); rg.x += dx; rg.y += dy; }
      rerouteAll();
      commit();
    }
  }

  // ---------- 启动 ----------
  async function init() {
    document.querySelectorAll('[data-cmd]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const cmd = commands[b.dataset.cmd];
        if (b.closest('.dropdown')) closeMenus();
        if (cmd) cmd();
      });
    });
    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.menu')) closeMenus();
    });
    ctxBar.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
    ctxBar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) onCtxAction(b.dataset.act, b.dataset.val);
    });
    $('help').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === $('help')) $('help').hidden = true; });

    if (host.kind === 'vscode') {
      $('btnSave').hidden = true;
      $('btnOpen').title = '从其他 .mindmap / JSON 文件导入（替换当前内容）';
    }
    $('btnFull').hidden = !host.canOpenFullTab;

    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerleave', () => { if (!drag && ui.hoverNode) { ui.hoverNode = null; requestRender(); } });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);

    buildTray();
    resize();

    const d = await host.load();
    doc = normalize(d);
    reindex();
    rerouteAll();
    pushHistory();
    const v = host.loadView();
    if (doc.anchor) {
      if (v && Number.isFinite(v.z)) view.z = clamp(v.z, 0.2, 4);
      centerOnAnchor();
    } else if (v && Number.isFinite(v.ox) && Number.isFinite(v.oy) && Number.isFinite(v.z)) {
      Object.assign(view, { ox: v.ox, oy: v.oy, z: clamp(v.z, 0.2, 4) });
    } else if (doc.nodes.length) fitView();
    else { view.ox = Math.round(W / 2 / G) * G; view.oy = Math.round(H / 2 / G) * G; }

    host.onExternalChange((nd) => {
      if (ui.editing) commitEdit(true);
      applyDoc(nd);
      pushHistory();
    });

    let seen = false;
    try { seen = localStorage.getItem('grid-mindmap:help-seen') === '1'; localStorage.setItem('grid-mindmap:help-seen', '1'); } catch (_) { seen = true; }
    if (!seen && !doc.nodes.length) $('help').hidden = false;

    refreshCtx();
    requestRender();
  }

  GM.inspect = () => ({ view: { ...view }, doc, routes, G });

  init();
})();
