// MCP 服务器冒烟测试：node scripts/test-mcp.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'mindmap-'));
const proc = spawn(process.execPath, [join(root, 'mcp-server', 'index.js')], { cwd: dir });

let buf = '';
const waiting = new Map();
proc.stdout.setEncoding('utf8');
proc.stdout.on('data', (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const msg = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    waiting.get(msg.id)?.(msg);
  }
});
let seq = 0;
const call = (method, params) => new Promise((resolve) => {
  const id = ++seq;
  waiting.set(id, resolve);
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
});
const tool = async (name, args) => {
  const r = await call('tools/call', { name, arguments: args });
  const text = r.result.content[0].text;
  if (r.result.isError) throw new Error(`${name}: ${text}`);
  return text;
};

try {
  const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  console.log('initialize:', init.result.serverInfo);
  const list = await call('tools/list', {});
  console.log('tools:', list.result.tools.map((t) => t.name).join(', '));
  console.log(await tool('mindmap_create', {
    path: 'demo',
    outline: '# 产品规划\n## 用户\n- 学生：主要群体\n- 职场人\n## 功能\n- 画布\n  - 格点\n  - 连线\n    - 自动寻路\n- 导出',
  }));
  console.log(await tool('mindmap_add_nodes', { path: 'demo', parent: '导出', nodes: ['PNG', { text: 'CSV', desc: 'Excel 可直接打开' }] }));
  console.log(await tool('mindmap_link', { path: 'demo', from: '学生', to: '画布', label: '最常用' }));
  console.log(await tool('mindmap_validate', { path: 'demo' }));
  console.log((await tool('mindmap_read', { path: 'demo.mindmap', format: 'csv' })).split('\n').length - 1, 'CSV 行');
  console.log('OK');
} finally {
  const exited = new Promise((r) => proc.once('exit', r));
  proc.stdin.end();
  await exited;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
