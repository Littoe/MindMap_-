// 把大纲（Markdown 列表 / 标题，或 JSON 树）排成格点导图文档；以及在已有导图上追加子节点。
'use strict';

const G = 24;
const MAX_DEPTH = 3;
const BRANCH_COLORS = ['blue', 'green', 'yellow', 'red', 'purple', 'gray'];
const NODE_COLORS = ['default', 'blue', 'green', 'yellow', 'red', 'purple', 'gray'];
const STICKER_COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];

const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// 节点文字 0.6 格字号：中日韩字符约占 0.6 格，其他字符约 0.33 格
function textCells(text) {
  let w = 0;
  for (const ch of String(text || '')) w += /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 0.6 : 0.33;
  return w;
}

function nodeSize(text) {
  const firstLine = String(text || '').split('\n').reduce((a, b) => (textCells(b) > textCells(a) ? b : a), '');
  const w = Math.min(12, Math.max(4, Math.ceil(textCells(firstLine) + 1.2)));
  const lines = Math.max(1, String(text || '').split('\n').length);
  return { w, h: Math.max(2, Math.min(6, lines + 1)) };
}

// "- 文字：描述" / "# 标题" / "1. 文字" → [{ text, desc, children }]
function parseOutline(src) {
  const roots = [];
  const stack = [];
  let listBase = 0; // 列表项挂在最近一个标题之下
  for (const raw of String(src || '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    let level, body;
    const h = /^(#{1,6})\s+(.*)$/.exec(raw.trim());
    const li = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(raw);
    if (h) {
      level = h[1].length - 1;
      listBase = level + 1;
      body = h[2];
    } else if (li) {
      const indent = li[1].replace(/\t/g, '  ').length;
      level = listBase + Math.floor(indent / 2);
      body = li[2];
    } else {
      continue;
    }
    body = body.replace(/\*\*(.*?)\*\*/g, '$1').trim();
    let text = body, desc = '';
    const m = /^(.+?)[：:]\s*(.+)$/.exec(body);
    if (m && m[1].length <= 24) { text = m[1].trim(); desc = m[2].trim(); }
    const item = { text, desc, children: [], heading: !!h };
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    if (stack.length) stack[stack.length - 1].item.children.push(item);
    else roots.push(item);
    stack.push({ level, item, heading: !!h });
  }
  return roots;
}

function normTree(t) {
  if (typeof t === 'string') return { text: t, desc: '', children: [] };
  return {
    text: String((t && (t.text || t.title || t.name)) || ''),
    desc: String((t && (t.desc || t.description || t.note)) || ''),
    color: t && NODE_COLORS.includes(t.color) ? t.color : undefined,
    children: Array.isArray(t && t.children) ? t.children.map(normTree) : [],
  };
}

// 每一层一列，叶子依次向下排，父节点垂直居中于子节点
function layoutTrees(roots, opts = {}) {
  const doc = { app: 'grid-mindmap', version: 1, grid: G, nodes: [], links: [], stickers: [], ranges: [], anchor: null };
  const colGap = opts.colGap || 4;
  const rowGap = opts.rowGap || 1;
  const depthW = [];
  const measure = (t, d) => {
    t.size = nodeSize(t.text);
    depthW[d] = Math.max(depthW[d] || 0, t.size.w);
    t.children.forEach((c) => measure(c, d + 1));
  };
  roots.forEach((r) => measure(r, 0));
  const colX = [];
  for (let d = 0, x = 0; d < depthW.length; d++) { colX[d] = x; x += depthW[d] + colGap; }

  let cursor = 0;
  let branch = 0;
  const place = (t, d, parent, color) => {
    let y;
    if (!t.children.length) {
      y = cursor;
      cursor += t.size.h + rowGap;
    } else {
      const ys = t.children.map((c, i) => place(c, d + 1, t, d === 0 && !t.color ? BRANCH_COLORS[(branch + i) % BRANCH_COLORS.length] : color));
      if (d === 0) branch += t.children.length;
      const first = ys[0], last = ys[ys.length - 1];
      y = Math.round((first.y + first.h / 2 + last.y + last.h / 2) / 2 - t.size.h / 2);
    }
    const node = {
      id: uid('n'), x: colX[d], y, w: t.size.w, h: t.size.h,
      text: t.text, desc: t.desc || '', color: t.color || (d === 0 ? 'default' : color || 'default'),
      pinned: false, parent: null, collapsed: false,
    };
    t.node = node;
    doc.nodes.push(node);
    return { y, h: t.size.h };
  };
  roots.forEach((r) => { place(r, 0, null, null); cursor += 2; });

  const link = (t, depth) => {
    for (const c of t.children) {
      // 画布最多 3 级父子关系；更深的层级改用普通连线挂在上级旁
      if (depth + 1 < MAX_DEPTH) c.node.parent = t.node.id;
      doc.links.push({ id: uid('l'), from: t.node.id, to: c.node.id, style: 'thin', arrow: 'none', label: '', labelSide: 'auto', sides: null });
      link(c, depth + 1);
    }
  };
  roots.forEach((r) => link(r, 0));
  // 父节点在 children 之后入栈，调整为先父后子，便于阅读文件
  const order = [];
  const walk = (t) => { order.push(t.node); t.children.forEach(walk); };
  roots.forEach(walk);
  doc.nodes = order;
  return doc;
}

function fromOutline(outline) {
  return layoutTrees(parseOutline(outline).map(normTree));
}

function fromTree(tree) {
  const roots = (Array.isArray(tree) ? tree : [tree]).map(normTree);
  return layoutTrees(roots);
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function depthOf(doc, n) {
  const byId = new Map(doc.nodes.map((x) => [x.id, x]));
  let d = 1, p = n;
  while (p.parent && byId.has(p.parent) && d <= MAX_DEPTH) { p = byId.get(p.parent); d++; }
  return d;
}

function findNode(doc, ref) {
  if (!ref) return null;
  return doc.nodes.find((n) => n.id === ref) || doc.nodes.find((n) => n.text === ref) ||
    doc.nodes.find((n) => n.text && n.text.includes(ref)) || null;
}

// 在 parentRef 右侧、已有子节点下方追加子节点；parentRef 为空则放在最下方作为新的顶层节点
function addNodes(doc, parentRef, items) {
  doc.nodes = doc.nodes || [];
  doc.links = doc.links || [];
  const parent = findNode(doc, parentRef);
  if (parentRef && !parent) throw new Error(`找不到节点：${parentRef}`);
  const added = [];
  for (const raw of items) {
    const t = normTree(raw);
    const size = nodeSize(t.text);
    let x, y;
    if (parent) {
      const kids = doc.nodes.filter((n) => n.parent === parent.id);
      x = parent.x + parent.w + 4;
      y = kids.length ? Math.max(...kids.map((k) => k.y + k.h)) + 1 : parent.y;
    } else {
      x = 0;
      y = doc.nodes.length ? Math.max(...doc.nodes.map((n) => n.y + n.h)) + 3 : 0;
    }
    while (doc.nodes.some((n) => overlaps(n, { x, y, w: size.w, h: size.h }))) y += 1;
    const deepOk = parent && depthOf(doc, parent) < MAX_DEPTH;
    const node = {
      id: uid('n'), x, y, w: size.w, h: size.h, text: t.text, desc: t.desc,
      color: t.color || (parent ? (parent.color === 'default' && depthOf(doc, parent) === 1 ? BRANCH_COLORS[0] : parent.color) : 'default'),
      pinned: false, parent: deepOk ? parent.id : null, collapsed: false,
    };
    doc.nodes.push(node);
    if (parent) doc.links.push({ id: uid('l'), from: parent.id, to: node.id, style: 'thin', arrow: 'none', label: '', labelSide: 'auto', sides: null });
    added.push(node);
    if (t.children.length) added.push(...addNodes(doc, node.id, t.children));
  }
  return added;
}

function validate(doc) {
  const errors = [], warnings = [];
  if (!doc || typeof doc !== 'object') return { errors: ['不是 JSON 对象'], warnings };
  if (doc.app !== 'grid-mindmap') warnings.push('缺少 "app": "grid-mindmap"（打开时会补上）');
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : (errors.push('nodes 必须是数组'), []);
  const ids = new Set();
  for (const n of nodes) {
    if (n.id == null) { errors.push('有节点缺少 id'); continue; }
    if (ids.has(String(n.id))) errors.push(`节点 id 重复：${n.id}`);
    ids.add(String(n.id));
    for (const k of ['x', 'y', 'w', 'h']) if (!Number.isInteger(n[k])) warnings.push(`节点 ${n.id} 的 ${k} 应为整数格（打开时会取整）`);
    if (n.w > 60 || n.h > 60 || n.w < 1 || n.h < 1) warnings.push(`节点 ${n.id} 尺寸应在 1~60 格之间`);
    if (n.color && !NODE_COLORS.includes(n.color)) warnings.push(`节点 ${n.id} 颜色 ${n.color} 无效，可选：${NODE_COLORS.join(' ')}`);
    if (n.parent != null && !nodes.some((m) => String(m.id) === String(n.parent))) warnings.push(`节点 ${n.id} 的 parent 不存在`);
  }
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) if (overlaps(nodes[i], nodes[j])) warnings.push(`节点 ${nodes[i].id} 与 ${nodes[j].id} 重叠（画布上不允许重叠）`);
  }
  for (const l of Array.isArray(doc.links) ? doc.links : []) {
    if (!ids.has(String(l.from)) || !ids.has(String(l.to))) errors.push(`连线 ${l.id} 引用了不存在的节点（打开时会被丢弃）`);
    if (String(l.from) === String(l.to)) errors.push(`连线 ${l.id} 连向自身`);
  }
  for (const s of Array.isArray(doc.stickers) ? doc.stickers : []) {
    if (s.text && [...s.text].length > 8) warnings.push(`贴纸 ${s.id} 文字超过 8 字（会被截断）`);
    if (s.size && !['S', 'M', 'L'].includes(s.size)) warnings.push(`贴纸 ${s.id} size 应为 S/M/L`);
  }
  return { errors, warnings };
}

module.exports = { G, NODE_COLORS, STICKER_COLORS, parseOutline, fromOutline, fromTree, addNodes, findNode, validate, uid };
