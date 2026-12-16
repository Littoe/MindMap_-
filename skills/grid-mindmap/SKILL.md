---
name: grid-mindmap
description: 创建、读取和修改格点思维导图（.mindmap 文件）。当用户要求“画思维导图 / 做导图 / 整理成脑图 / 把大纲变成导图”，或要读取、修改 .mindmap 文件时使用。
---

# 格点思维导图

`.mindmap` 是格点思维导图插件的文件格式（UTF-8 JSON）。在 Cursor、Trae、VS Code、CodeBuddy 等装了插件的 IDE 里双击即可用画布打开；没装插件时也可以用浏览器打开 `src/index.html` 再“打开”导入。

## 首选：用 MCP 工具

如果已经连接了 `grid-mindmap` MCP 服务器，直接调用工具，不要手写坐标：

| 工具 | 用途 |
| --- | --- |
| `mindmap_create` | 从 Markdown 大纲或 JSON 树自动排版生成文件 |
| `mindmap_read` | 读取为文本大纲 / CSV / JSON |
| `mindmap_add_nodes` | 在某节点下追加子节点（自动摆放、自动连线） |
| `mindmap_link` | 在两个节点之间加联系连线（可带注释和箭头） |
| `mindmap_validate` | 检查重叠、重复 id、无效引用 |
| `mindmap_format` | 查看完整格式说明 |

大纲写法：

```markdown
# 中心主题
- 分支 A：这一句会成为节点描述
  - 子项 A1
  - 子项 A2
- 分支 B
```

## 没有 MCP 时：手写 JSON

1. 先读 [FORMAT.md](FORMAT.md)。
2. 一层一列：顶层节点 `x = 0`，下一层 `x += 上一层最宽节点 + 4`。
3. 叶子节点依次向下排，每个占 `h + 1` 行；父节点垂直居中于自己的子节点。
4. 节点宽 `w ≈ 字数 × 0.6 + 2`（4~12），高 `h = 2`；**任何两个节点不能重叠**。
5. 每个子节点写 `parent`（最多 3 级），并加一条 `from: 父, to: 子, style: "thin", arrow: "none"` 的连线。
6. 第一层分支可用不同颜色（blue / green / yellow / red / purple），下级沿用分支颜色。
7. 写完后告诉用户：在 IDE 中打开该文件即可看到画布。
