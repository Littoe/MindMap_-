#!/usr/bin/env node
// 格点思维导图 MCP 服务器（stdio，零依赖）：让 Claude / Kimi / WorkBuddy / Trae / Cursor 等 AI 读写 .mindmap 文件。
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const L = require('./layout');

const PKG = require('../package.json');
const ROOT = path.join(__dirname, '..');
const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];

// 复用画布的导出逻辑（CSV / Markdown 大纲），保证与插件里的“导出”一致
function loadExporter() {
  const ctx = { window: {}, TextEncoder, atob: (s) => Buffer.from(s, 'base64').toString('binary') };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'exporter.js'), 'utf8'), ctx);
  return ctx.window.GM.exporter;
}
const EX = loadExporter();

function resolvePath(p) {
  if (!p || typeof p !== 'string') throw new Error('缺少 path 参数');
  let f = path.resolve(process.env.MINDMAP_ROOT || process.cwd(), p);
  if (!/\.(mindmap|json)$/i.test(f)) f += '.mindmap';
  return f;
}

function readDoc(p) {
  const f = resolvePath(p);
  const text = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
  const doc = text.trim() ? JSON.parse(text) : {};
  for (const k of ['nodes', 'links', 'stickers', 'ranges']) if (!Array.isArray(doc[k])) doc[k] = [];
  return { f, doc };
}

function writeDoc(f, doc) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const out = { app: 'grid-mindmap', version: 1, grid: L.G, ...doc };
  fs.writeFileSync(f, JSON.stringify(out, null, 2), 'utf8');
}

const formatDoc = () => fs.readFileSync(path.join(ROOT, 'skills', 'grid-mindmap', 'FORMAT.md'), 'utf8');

const TOOLS = [
  {
    name: 'mindmap_format',
    description: '返回 .mindmap 文件格式说明（字段、坐标单位、颜色、层级规则）。手写或修改 .mindmap JSON 之前先调用。',
    inputSchema: { type: 'object', properties: {} },
    run: () => formatDoc(),
  },
  {
    name: 'mindmap_create',
    description: '根据 Markdown 大纲（标题 / 缩进列表，“文字：描述”会拆成节点标题与描述）或 JSON 树自动排版，生成 .mindmap 文件。生成后可在 Cursor / Trae / VS Code 等装了格点思维导图插件的 IDE 里直接打开编辑。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '输出文件路径（相对当前工作目录），自动补 .mindmap 后缀' },
        outline: { type: 'string', description: 'Markdown 大纲，例如 "# 主题\\n- 分支A：说明\\n  - 子项"' },
        tree: { description: 'JSON 树：{ text, desc?, color?, children?: [...] }，或它的数组；与 outline 二选一' },
        overwrite: { type: 'boolean', description: '文件已存在时是否覆盖，默认 false' },
      },
      required: ['path'],
    },
    run(a) {
      const f = resolvePath(a.path);
      if (fs.existsSync(f) && !a.overwrite) throw new Error(`文件已存在：${f}（如需覆盖请传 overwrite: true）`);
      let doc;
      if (a.tree) doc = L.fromTree(typeof a.tree === 'string' ? JSON.parse(a.tree) : a.tree);
      else if (a.outline) doc = L.fromOutline(a.outline);
      else throw new Error('需要 outline 或 tree');
      if (!doc.nodes.length) throw new Error('大纲里没有解析到任何节点（请使用 # 标题或 - 列表）');
      writeDoc(f, doc);
      return `已生成 ${f}\n节点 ${doc.nodes.length} 个，连线 ${doc.links.length} 条。\n\n${EX.markdown(doc)}`;
    },
  },
  {
    name: 'mindmap_read',
    description: '读取 .mindmap 文件，返回文本大纲（默认）、CSV 表格或原始 JSON。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        format: { type: 'string', enum: ['outline', 'csv', 'json'], description: '默认 outline' },
      },
      required: ['path'],
    },
    run(a) {
      const { doc } = readDoc(a.path);
      if (a.format === 'json') return JSON.stringify(doc, null, 2);
      if (a.format === 'csv') return EX.csv(doc, L.G, {}).replace(/^\uFEFF/, '');
      const ids = doc.nodes.map((n) => `- ${n.id}：${n.text || '(未命名)'}`).join('\n');
      return `${EX.markdown(doc)}\n## 节点 id\n${ids}`;
    },
  },
  {
    name: 'mindmap_add_nodes',
    description: '在已有 .mindmap 文件中追加节点：指定 parent（节点 id 或标题文字）则作为其子节点放在右侧并自动连线，不指定则作为新的顶层节点放在最下方。nodes 可以是字符串或 { text, desc?, color?, children? }。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        parent: { type: 'string', description: '父节点 id 或标题（模糊匹配）' },
        nodes: { type: 'array', items: {}, description: '要追加的节点' },
      },
      required: ['path', 'nodes'],
    },
    run(a) {
      const { f, doc } = readDoc(a.path);
      const added = L.addNodes(doc, a.parent, a.nodes || []);
      writeDoc(f, doc);
      return `已追加 ${added.length} 个节点：${added.map((n) => `${n.text}(${n.id})`).join('、')}`;
    },
  },
  {
    name: 'mindmap_link',
    description: '在两个节点之间建立联系连线（节点 id 或标题），可设线型、箭头和注释。路线由画布打开时自动计算。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        label: { type: 'string' },
        arrow: { type: 'string', enum: ['none', 'forward', 'backward', 'both'] },
        style: { type: 'string', enum: ['thick', 'thin', 'longdash', 'shortdash'] },
      },
      required: ['path', 'from', 'to'],
    },
    run(a) {
      const { f, doc } = readDoc(a.path);
      const from = L.findNode(doc, a.from), to = L.findNode(doc, a.to);
      if (!from || !to) throw new Error(`找不到节点：${!from ? a.from : a.to}`);
      if (from.id === to.id) throw new Error('不能连向自身');
      const link = {
        id: L.uid('l'), from: from.id, to: to.id, style: a.style || 'thin', arrow: a.arrow || 'forward',
        label: a.label || '', labelSide: 'auto', sides: null,
      };
      doc.links.push(link);
      writeDoc(f, doc);
      return `已连线：${from.text} → ${to.text}${link.label ? `（${link.label}）` : ''}`;
    },
  },
  {
    name: 'mindmap_validate',
    description: '检查 .mindmap 文件（或直接传入 JSON 文本）是否符合格式：id 重复、节点重叠、无效引用等。',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string', description: '直接传入 JSON 文本（与 path 二选一）' } },
    },
    run(a) {
      const doc = a.content ? JSON.parse(a.content) : readDoc(a.path).doc;
      const { errors, warnings } = L.validate(doc);
      if (!errors.length && !warnings.length) return '格式正确。';
      return [errors.length ? `错误：\n- ${errors.join('\n- ')}` : '', warnings.length ? `提醒：\n- ${warnings.join('\n- ')}` : ''].filter(Boolean).join('\n\n');
    },
  },
];

// ---------- JSON-RPC over stdio（每行一条消息） ----------
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }

function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => id !== undefined && send({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => id !== undefined && send({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize': {
      const want = params && params.protocolVersion;
      return reply({
        protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'grid-mindmap', version: PKG.version },
        instructions: '格点思维导图：用 mindmap_create 从大纲生成 .mindmap，mindmap_read 读取，mindmap_add_nodes / mindmap_link 修改。手写 JSON 前先看 mindmap_format。',
      });
    }
    case 'ping': return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === (params && params.name));
      if (!tool) return fail(-32602, `未知工具：${params && params.name}`);
      try {
        return reply({ content: [{ type: 'text', text: String(tool.run((params && params.arguments) || {})) }] });
      } catch (err) {
        return reply({ content: [{ type: 'text', text: `出错：${err.message}` }], isError: true });
      }
    }
    default:
      if (method && method.startsWith('notifications/')) return undefined;
      return fail(-32601, `不支持的方法：${method}`);
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch (_) { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    if (Array.isArray(msg)) msg.forEach(handle);
    else handle(msg);
  }
});
process.stdin.on('end', () => process.exit(0));
