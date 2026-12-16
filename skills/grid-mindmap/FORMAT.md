# .mindmap 文件格式

`.mindmap` 是 UTF-8 JSON。格点思维导图插件（Cursor / Trae / VS Code / CodeBuddy 等）会直接用画布打开它；浏览器扩展与网页版可通过“打开”导入。

```json
{
  "app": "grid-mindmap",
  "version": 1,
  "grid": 24,
  "nodes": [
    { "id": "n1", "x": 0, "y": 0, "w": 5, "h": 2, "text": "核心问题", "desc": "", "color": "default", "pinned": false, "parent": null, "collapsed": false },
    { "id": "n2", "x": 9, "y": 0, "w": 5, "h": 2, "text": "原因分析", "desc": "第一行\n第二行", "color": "blue", "pinned": true, "parent": "n1", "collapsed": false }
  ],
  "links": [
    { "id": "l1", "from": "n1", "to": "n2", "style": "thin", "arrow": "none", "label": "", "labelSide": "auto", "sides": null }
  ],
  "stickers": [
    { "id": "s1", "x": -60, "y": 40, "size": "M", "color": "#ffd43b", "text": "重点" }
  ],
  "ranges": [
    { "id": "r1", "x": -2, "y": -2, "w": 18, "h": 6, "color": "#2f9e5b" }
  ],
  "anchor": { "x": 7, "y": 8 }
}
```

## 坐标与尺寸

- 1 格 = 24 px。节点、范围、锚点用**整数格**；贴纸用**像素**（圆心坐标，不受格点约束）。
- 节点 `x, y` 是左上角格坐标，`w, h` 为 1~60 格。节点文字一行约占 1 格高，每个汉字约 0.6 格宽，常用 `w = 字数 × 0.6 + 2`、`h = 2`。
- **节点之间不能重叠**，建议左右留 3~4 格、上下留 1 格。

## 字段

| 字段 | 取值 |
| --- | --- |
| `nodes[].color` | `default` `blue` `green` `yellow` `red` `purple` `gray` |
| `nodes[].desc` | 描述（节点注释），可多行 |
| `nodes[].pinned` | 描述是否常驻展开（导出时也显示） |
| `nodes[].parent` | 父节点 id。最多 3 级：节点 → 子节点 → 孙节点；子 / 孙节点依次更淡（1 / 0.8 / 0.6） |
| `nodes[].collapsed` | 是否收起全部下级 |
| `links[].style` | `thick` 粗实线、`thin` 细实线、`longdash` 长虚线、`shortdash` 短虚线 |
| `links[].arrow` | `none` `forward`（from→to）`backward` `both` |
| `links[].label` / `labelSide` | 连线注释；位置 `auto` `left` `right`（沿 from→to 方向） |
| `links[].sides` | `null` 自动寻路；手动锁定时如 `"right-left"` |
| 连线颜色 | 不存储：父子连线跟随上级节点颜色，其余为深灰 |
| `stickers[].size` | `S` `M` `L`（直径 0.7 / 1.2 / 1.7 格） |
| `stickers[].color` | `#ff6b6b` `#ffa94d` `#ffd43b` `#69db7c` `#38d9a9` `#4dabf7` `#9775fa` `#f783ac` |
| `stickers[].text` | 不超过 8 个字 |
| `ranges[]` | 整格矩形区域，`color` 为 `#rrggbb` |
| `anchor` | 锚点格坐标；打开文件时画布以它为中心。必须落在节点、连线、贴纸以外的格点上；可为 `null` |

## 规则

- 每条父子关系通常也有一条 `from: 父, to: 子` 的连线，颜色会自动跟随父节点。
- 连线路线不用写：画布打开时沿格点自动寻路，从节点四边中点出入。
- 缺失或非法字段在打开时会被修正；引用不存在节点的连线会被丢弃。
