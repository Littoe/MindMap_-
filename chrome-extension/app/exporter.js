/* 导出：CSV 表格、Markdown 文本大纲、无依赖 PDF（每页嵌入一张 JPEG）。 */
(function () {
  'use strict';
  const GM = (window.GM = window.GM || {});

  const STYLE_NAMES = { thick: '粗实线', thin: '细实线', longdash: '长虚线', shortdash: '短虚线' };
  const ARROW_NAMES = { none: '无箭头', forward: '顺箭头', backward: '逆箭头', both: '双箭头' };
  const ARROW_SYMBOLS = { none: '——', forward: '→', backward: '←', both: '↔' };

  function nodeName(doc, id) {
    const n = doc.nodes.find((x) => x.id === id);
    return n ? n.text || '(未命名)' : '(已删除)';
  }

  const SIDE_NAMES = { auto: '自动', left: '左侧', right: '右侧' };

  // opts.linkColor(l)：连线颜色由上级节点决定，交给画布计算
  function csv(doc, grid, opts) {
    const esc = (v) => {
      const s = v == null ? '' : String(v);
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const linkColor = (opts && opts.linkColor) || (() => '');
    const rows = [['类型', 'ID', '文字', '描述', '父节点', '层级', '起点节点', '终点节点', '线型', '箭头', 'X(格)', 'Y(格)', '宽(格)', '高(格)', '颜色', '尺寸', '固定展开', '已收起', '注释位置']];
    const byId = new Map(doc.nodes.map((n) => [n.id, n]));
    const level = (n) => {
      let d = 1, p = n;
      while (p.parent && byId.has(p.parent) && d < 10) { p = byId.get(p.parent); d++; }
      return d;
    };
    for (const n of doc.nodes) {
      const parent = n.parent && byId.has(n.parent) ? `${nodeName(doc, n.parent)} (${n.parent})` : '';
      rows.push(['节点', n.id, n.text, n.desc, parent, level(n), '', '', '', '', n.x, n.y, n.w, n.h, n.color, '', n.pinned ? '是' : '否', n.collapsed ? '是' : '否', '']);
    }
    for (const l of doc.links) {
      rows.push(['连线', l.id, l.label, '', '', '', `${nodeName(doc, l.from)} (${l.from})`, `${nodeName(doc, l.to)} (${l.to})`,
        STYLE_NAMES[l.style] || l.style, ARROW_NAMES[l.arrow] || l.arrow, '', '', '', '', linkColor(l), '', '', '', l.label ? SIDE_NAMES[l.labelSide] || '自动' : '']);
    }
    for (const s of doc.stickers) {
      rows.push(['贴纸', s.id, s.text, '', '', '', '', '', '', '', +(s.x / grid).toFixed(2), +(s.y / grid).toFixed(2), '', '', s.color, s.size, '', '', '']);
    }
    for (const r of doc.ranges || []) {
      rows.push(['范围', r.id, '', '', '', '', '', '', '', '', r.x, r.y, r.w, r.h, r.color, '', '', '', '']);
    }
    if (doc.anchor) {
      rows.push(['锚点', 'anchor', '', '', '', '', '', '', '', '', doc.anchor.x, doc.anchor.y, '', '', '', '', '', '', '']);
    }
    return '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  }

  function markdown(doc) {
    const lines = ['# 思维导图', ''];
    if (doc.nodes.length) {
      lines.push('## 节点');
      const ids = new Set(doc.nodes.map((n) => n.id));
      const kids = new Map();
      for (const n of doc.nodes) {
        if (!n.parent || !ids.has(n.parent)) continue;
        if (!kids.has(n.parent)) kids.set(n.parent, []);
        kids.get(n.parent).push(n);
      }
      const walk = (n, depth) => {
        const desc = n.desc ? '：' + n.desc.replace(/\s*\n\s*/g, ' ') : '';
        lines.push(`${'  '.repeat(depth)}- **${n.text || '(未命名)'}**${desc}`);
        for (const c of kids.get(n.id) || []) walk(c, depth + 1);
      };
      for (const n of doc.nodes) if (!n.parent || !ids.has(n.parent)) walk(n, 0);
      lines.push('');
    }
    if (doc.links.length) {
      lines.push('## 联系');
      for (const l of doc.links) {
        const label = l.label ? '：' + l.label : '';
        lines.push(`- ${nodeName(doc, l.from)} ${ARROW_SYMBOLS[l.arrow] || '——'} ${nodeName(doc, l.to)}${label}（${STYLE_NAMES[l.style] || ''}）`);
      }
      lines.push('');
    }
    const st = doc.stickers.filter((s) => s.text);
    if (st.length) {
      lines.push('## 贴纸');
      for (const s of st) lines.push('- ' + s.text);
      lines.push('');
    }
    return lines.join('\n');
  }

  function dataUrlToBytes(url) {
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** pages: [{ canvas, pw, ph }]，pw/ph 为页面尺寸（pt）。 */
  function pdf(pages) {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let offset = 0;
    const push = (data) => {
      const b = typeof data === 'string' ? enc.encode(data) : data;
      chunks.push(b);
      offset += b.length;
    };
    const num = (v) => (Math.round(v * 100) / 100).toString();
    const obj = (id, body) => {
      offsets[id] = offset;
      push(`${id} 0 obj\n`);
      body();
      push('\nendobj\n');
    };

    push('%PDF-1.4\n');
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`));
    pages.forEach((p, i) => {
      const pageId = 3 + i * 3, contentId = pageId + 1, imageId = pageId + 2;
      const jpeg = dataUrlToBytes(p.canvas.toDataURL('image/jpeg', 0.92));
      obj(pageId, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.pw)} ${num(p.ph)}] ` +
        `/Resources << /XObject << /Im${i} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`));
      const content = `q ${num(p.pw)} 0 0 ${num(p.ph)} 0 0 cm /Im${i} Do Q`;
      obj(contentId, () => {
        push(`<< /Length ${content.length} >>\nstream\n`);
        push(content);
        push('\nendstream');
      });
      obj(imageId, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${p.canvas.width} /Height ${p.canvas.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
        push(jpeg);
        push('\nendstream');
      });
    });

    const total = 3 + pages.length * 3;
    const xref = offset;
    let tail = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let i = 1; i < total; i++) tail += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    tail += `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    push(tail);

    const out = new Uint8Array(offset);
    let pos = 0;
    for (const c of chunks) { out.set(c, pos); pos += c.length; }
    return out;
  }

  GM.exporter = { csv, markdown, pdf, STYLE_NAMES, ARROW_NAMES, ARROW_SYMBOLS };
})();
