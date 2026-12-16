/*
 * 连线路由：在半格点阵上计算从节点四边正中间发出的正交折线。
 * 坐标单位为“半格”（1 格 = 2 单位），这样奇数宽/高节点的边中点也落在点阵上。
 * 先尝试一组规整的候选形状（直线 / L / Z / U），全部被遮挡时退回 A* 搜索。
 */
(function () {
  'use strict';
  const GM = (window.GM = window.GM || {});

  const SIDES = ['top', 'right', 'bottom', 'left'];
  const NORMAL = {
    top: { x: 0, y: -1 },
    right: { x: 1, y: 0 },
    bottom: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
  };
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  const BEND = 3;
  const OFFGRID = 0.6;
  const STUB = 2;
  const PORT_BUSY = 14; // 出入口已被其他连线占用时的附加代价
  const OVERLAP = 1.5; // 与其他连线共线重叠时每单位长度的附加代价

  const rectOf = (n) => ({ x0: n.x * 2, y0: n.y * 2, x1: (n.x + n.w) * 2, y1: (n.y + n.h) * 2 });

  function portOf(r, side) {
    switch (side) {
      case 'top': return { x: (r.x0 + r.x1) / 2, y: r.y0 };
      case 'bottom': return { x: (r.x0 + r.x1) / 2, y: r.y1 };
      case 'left': return { x: r.x0, y: (r.y0 + r.y1) / 2 };
      default: return { x: r.x1, y: (r.y0 + r.y1) / 2 };
    }
  }

  const dirIndex = (d) => (d.x === 1 ? 0 : d.y === 1 ? 1 : d.x === -1 ? 2 : 3);
  const same = (a, b) => a.x === b.x && a.y === b.y;

  function simplify(pts) {
    const out = [];
    for (const p of pts) {
      if (out.length && same(out[out.length - 1], p)) continue;
      out.push({ x: p.x, y: p.y });
      while (out.length >= 3) {
        const a = out[out.length - 3], b = out[out.length - 2], c = out[out.length - 1];
        const dx1 = Math.sign(b.x - a.x), dy1 = Math.sign(b.y - a.y);
        const dx2 = Math.sign(c.x - b.x), dy2 = Math.sign(c.y - b.y);
        if (dx1 === dx2 && dy1 === dy2 && (a.x === c.x || a.y === c.y)) out.splice(out.length - 2, 1);
        else break;
      }
    }
    return out;
  }

  function validShape(pts, dS, dE, minStub) {
    if (pts.length < 2) return false;
    const dirs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (a.x !== b.x && a.y !== b.y) return false;
      dirs.push({ x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) });
    }
    if (dirs[0].x !== dS.x || dirs[0].y !== dS.y) return false;
    const last = dirs[dirs.length - 1];
    if (last.x !== -dE.x || last.y !== -dE.y) return false;
    for (let i = 1; i < dirs.length; i++) {
      if (dirs[i].x === -dirs[i - 1].x && dirs[i].y === -dirs[i - 1].y) return false;
    }
    const segLen = (i) => Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
    if (segLen(0) < minStub || segLen(pts.length - 2) < minStub) return false;
    return true;
  }

  function cost(pts) {
    let c = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      const off = a.y === b.y ? a.y & 1 : a.x & 1;
      c += len * (off ? 1 + OFFGRID : 1);
    }
    return c + BEND * (pts.length - 2);
  }

  // 与其他连线共线重叠的长度，用于让多条连线尽量不挤在同一条格线上
  function overlapLen(pts, occupied) {
    if (!occupied || !occupied.length) return 0;
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const hz = a.y === b.y;
      const lo = hz ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
      const hi = hz ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
      for (const s of occupied) {
        if (hz ? s.a.y !== a.y || s.b.y !== a.y : s.a.x !== a.x || s.b.x !== a.x) continue;
        const slo = hz ? Math.min(s.a.x, s.b.x) : Math.min(s.a.y, s.b.y);
        const shi = hz ? Math.max(s.a.x, s.b.x) : Math.max(s.a.y, s.b.y);
        total += Math.max(0, Math.min(hi, shi) - Math.max(lo, slo));
      }
    }
    return total;
  }

  function segHitsRect(a, b, r) {
    return Math.max(a.x, b.x) >= r.x0 && Math.min(a.x, b.x) <= r.x1 &&
      Math.max(a.y, b.y) >= r.y0 && Math.min(a.y, b.y) <= r.y1;
  }

  // rects[0] 为起点节点，rects[1] 为终点节点
  function collides(pts, rects) {
    const last = pts.length - 2;
    for (let i = 0; i <= last; i++) {
      for (let k = 0; k < rects.length; k++) {
        if (k === 0 && i === 0) continue;
        if (k === 1 && i === last) continue;
        if (segHitsRect(pts[i], pts[i + 1], rects[k])) return true;
      }
    }
    return false;
  }

  function uniq(arr) {
    return [...new Set(arr)];
  }

  function candidates(S, dS, E, dE, A, B) {
    const list = [];
    const S1 = { x: S.x + dS.x * STUB, y: S.y + dS.y * STUB };
    const E1 = { x: E.x + dE.x * STUB, y: E.y + dE.y * STUB };
    const ev = (v) => Math.round(v / 2) * 2;
    const minX = Math.min(A.x0, B.x0) - STUB, maxX = Math.max(A.x1, B.x1) + STUB;
    const minY = Math.min(A.y0, B.y0) - STUB, maxY = Math.max(A.y1, B.y1) + STUB;
    const xs = uniq([ev((S1.x + E1.x) / 2), minX, maxX, S1.x, E1.x]);
    const ys = uniq([ev((S1.y + E1.y) / 2), minY, maxY, S1.y, E1.y]);
    const add = (mid) => list.push([simplify([S, S1, ...mid, E1, E]), STUB]);

    add([]);
    add([{ x: E1.x, y: S1.y }]);
    add([{ x: S1.x, y: E1.y }]);
    for (const x of xs) add([{ x, y: S1.y }, { x, y: E1.y }]);
    for (const y of ys) add([{ x: S1.x, y }, { x: E1.x, y }]);
    for (const x of xs) {
      for (const y of ys) {
        add([{ x: S1.x, y }, { x, y }, { x, y: E1.y }]);
        add([{ x, y: S1.y }, { x, y }, { x: E1.x, y }]);
      }
    }

    // 两节点贴得很近时，没有出线余量的紧凑形状
    const mx = Math.round((S.x + E.x) / 2), my = Math.round((S.y + E.y) / 2);
    const tight = [
      [S, E],
      [S, { x: mx, y: S.y }, { x: mx, y: E.y }, E],
      [S, { x: S.x, y: my }, { x: E.x, y: my }, E],
      [S, { x: E.x, y: S.y }, E],
      [S, { x: S.x, y: E.y }, E],
    ];
    for (const pts of tight) list.push([simplify(pts), 1]);
    return list;
  }

  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(key, val) {
      const a = this.k, b = this.v;
      let i = a.length;
      a.push(key); b.push(val);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p] <= key) break;
        a[i] = a[p]; b[i] = b[p]; i = p;
      }
      a[i] = key; b[i] = val;
    }
    pop() {
      const a = this.k, b = this.v;
      const topK = a[0], topV = b[0];
      const lk = a.pop(), lv = b.pop();
      const n = a.length;
      if (n) {
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          if (l >= n) break;
          const r = l + 1;
          const m = r < n && a[r] < a[l] ? r : l;
          if (a[m] >= lk) break;
          a[i] = a[m]; b[i] = b[m]; i = m;
        }
        a[i] = lk; b[i] = lv;
      }
      this.lastKey = topK;
      return topV;
    }
  }

  function astar(S, dS, E, dE, rects, margin) {
    const A = rects[0], B = rects[1];
    const x0 = Math.min(A.x0, B.x0) - margin, y0 = Math.min(A.y0, B.y0) - margin;
    const x1 = Math.max(A.x1, B.x1) + margin, y1 = Math.max(A.y1, B.y1) + margin;
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    if (W * H > 250000) return null;

    const blocked = new Uint8Array(W * H);
    for (const r of rects) {
      const ax = Math.max(r.x0, x0), bx = Math.min(r.x1, x1);
      const ay = Math.max(r.y0, y0), by = Math.min(r.y1, y1);
      for (let y = ay; y <= by; y++) {
        for (let x = ax; x <= bx; x++) blocked[(y - y0) * W + (x - x0)] = 1;
      }
    }

    const N = W * H * 4;
    const g = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const sd = dirIndex(dS), ed = dirIndex({ x: -dE.x, y: -dE.y });
    const S1 = { x: S.x + dS.x, y: S.y + dS.y };
    const ex = E.x, ey = E.y;
    const heur = (x, y) => Math.abs(x - ex) + Math.abs(y - ey);

    const start = ((S.y - y0) * W + (S.x - x0)) * 4 + sd;
    g[start] = 0;
    const heap = new Heap();
    heap.push(heur(S.x, S.y), start);

    let goal = -1, iter = 0;
    while (heap.size && iter++ < 400000) {
      const st = heap.pop();
      const f = heap.lastKey;
      const d = st & 3, cell = st >> 2;
      const cx = (cell % W) + x0, cy = ((cell / W) | 0) + y0;
      const gc = g[st];
      if (f > gc + heur(cx, cy) + 1e-9) continue;
      if (cx === ex && cy === ey) { goal = st; break; }
      const pinned = (cx === S.x && cy === S.y) || (cx === S1.x && cy === S1.y);
      for (let nd = 0; nd < 4; nd++) {
        if (nd === ((d + 2) & 3)) continue;
        if (pinned && nd !== d) continue;
        const nx = cx + DX[nd], ny = cy + DY[nd];
        if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
        if (nx === ex && ny === ey) {
          if (nd !== ed || d !== ed) continue;
        } else if (blocked[(ny - y0) * W + (nx - x0)]) continue;
        const off = nd & 1 ? nx & 1 : ny & 1;
        const ng = gc + (off ? 1 + OFFGRID : 1) + (nd !== d ? BEND : 0);
        const ns = ((ny - y0) * W + (nx - x0)) * 4 + nd;
        if (ng < g[ns]) {
          g[ns] = ng;
          prev[ns] = st;
          heap.push(ng + heur(nx, ny), ns);
        }
      }
    }
    if (goal < 0) return null;
    const pts = [];
    for (let s = goal; s >= 0; s = prev[s]) {
      const cell = s >> 2;
      pts.push({ x: (cell % W) + x0, y: ((cell / W) | 0) + y0 });
    }
    pts.reverse();
    return simplify(pts);
  }

  /**
   * 计算两节点间所有可行路线，按代价从低到高排序。
   * 返回 [{ key:'right-left', fromSide, toSide, pts:[{x,y}](半格单位), cost }]，至少一条。
   * opts.only: 只计算指定出入边组合；opts.astar=false: 拖拽时跳过 A*；
   * opts.usedFrom / opts.usedTo: 起终点节点上已被占用的边（Set），尽量避开；
   * opts.occupied: 其他连线的线段 [{a,b}]（半格单位），尽量不与之共线重叠。
   */
  function routeLink(nodes, from, to, opts) {
    opts = opts || {};
    const A = rectOf(from), B = rectOf(to);
    const PAD = 64;
    const bx0 = Math.min(A.x0, B.x0) - PAD, by0 = Math.min(A.y0, B.y0) - PAD;
    const bx1 = Math.max(A.x1, B.x1) + PAD, by1 = Math.max(A.y1, B.y1) + PAD;
    const rects = [A, B];
    for (const n of nodes) {
      if (n === from || n === to) continue;
      const r = rectOf(n);
      if (r.x1 >= bx0 && r.x0 <= bx1 && r.y1 >= by0 && r.y0 <= by1) rects.push(r);
    }

    const pairs = [];
    if (opts.only) pairs.push(opts.only.split('-'));
    else for (const fs of SIDES) for (const ts of SIDES) pairs.push([fs, ts]);

    const out = [], loose = [];
    for (const [fs, ts] of pairs) {
      if (!NORMAL[fs] || !NORMAL[ts]) continue;
      const S = portOf(A, fs), E = portOf(B, ts);
      const dS = NORMAL[fs], dE = NORMAL[ts];
      let best = null, blockedBest = null;
      for (const [pts, minStub] of candidates(S, dS, E, dE, A, B)) {
        if (!validShape(pts, dS, dE, minStub)) continue;
        const c = cost(pts) + overlapLen(pts, opts.occupied) * OVERLAP;
        if (!collides(pts, rects)) {
          if (!best || c < best.cost) best = { pts, cost: c };
        } else if (!blockedBest || c < blockedBest.cost) {
          blockedBest = { pts, cost: c };
        }
      }
      if (!best && opts.astar !== false) {
        const p = astar(S, dS, E, dE, rects, 12) || astar(S, dS, E, dE, rects, 40);
        if (p) best = { pts: p, cost: cost(p) + overlapLen(p, opts.occupied) * OVERLAP };
      }
      const key = fs + '-' + ts;
      const busy = ((opts.usedFrom && opts.usedFrom.has(fs)) ? PORT_BUSY : 0) + ((opts.usedTo && opts.usedTo.has(ts)) ? PORT_BUSY : 0);
      if (best) best.cost += busy;
      if (blockedBest) blockedBest.cost += busy;
      if (best) out.push({ key, fromSide: fs, toSide: ts, pts: best.pts, cost: best.cost });
      else if (blockedBest) loose.push({ key, fromSide: fs, toSide: ts, pts: blockedBest.pts, cost: blockedBest.cost + 1000, blocked: true });
    }

    let result = out.length ? out : loose;
    if (!result.length) {
      result = [{ key: 'right-left', fromSide: 'right', toSide: 'left', pts: [portOf(A, 'right'), portOf(B, 'left')], cost: 1e6, blocked: true }];
    }
    result.sort((a, b) => a.cost - b.cost);
    const seen = new Set();
    return result.filter((c) => {
      const sig = c.pts.map((p) => p.x + ',' + p.y).join(' ');
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
  }

  GM.routeLink = routeLink;
  GM.SIDES = SIDES;
})();
