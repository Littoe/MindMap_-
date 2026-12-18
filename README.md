# 格点思维导图 MindMap

更好用的思维导图：在**无限格点画布**上画节点、拉连线、贴贴纸，可以用在 **Cursor / Trae / VS Code / CodeBuddy / Kimi / WorkBuddy / Claude** 等 IDE 和 AI 工具里。

- 节点吸附格点，连线沿格点自动寻路、圆角拐弯，可在多条备选路线中切换
- 节点 → 子节点 → 孙节点三级，层级越深越淡；描述框自适应、不遮挡节点
- 彩色元素贴纸、颜色范围、图钉锚点（打开文件时以锚点为中心）
- 导出：画布 PNG / PDF、透明抠图的框架 PNG、部分导出、CSV、文本大纲
- 全程一只鼠标，零第三方依赖，完全离线

**演示**：[演示视频（1 分 43 秒）](presentation/格点思维导图-演示视频.mp4) · [展示 PPT（8 页）](presentation/格点思维导图-展示.pptx)

## 选择你的工具

| 工具 | 用法 | 安装 |
| --- | --- | --- |
| **Cursor / Trae / VS Code / CodeBuddy / Windsurf / VSCodium** | 打开 `*.mindmap` 文件即进入画布 | 安装 [`dist/grid-mindmap-0.4.0.vsix`](dist/) |
| **Kimi 网页版**（kimi.com） | 浏览器侧边栏里和 Kimi 并排画图 | 加载 [`chrome-extension/`](chrome-extension/) |
| **Claude Code / Claude Desktop** | 让 Claude 从大纲生成、读取、修改导图 | 插件市场或 MCP 服务器 |
| **WorkBuddy / Kimi CLI / Trae 智能体 / Cursor Agent 等支持 MCP 的 AI** | 同上，通过 MCP 工具读写 `.mindmap` | 添加 MCP 服务器 |
| **任意浏览器** | 不装插件直接用 | 打开 [`src/index.html`](src/index.html) |

各工具的详细步骤见 **[docs/IDE适配.md](docs/IDE适配.md)**。

## 快速安装

### 编辑器插件（Cursor / Trae / VS Code / CodeBuddy …）

1. 下载 [`dist/grid-mindmap-0.4.0.vsix`](dist/)。
2. 按 `Ctrl+Shift+P`，执行 **Extensions: Install from VSIX...**（Trae 等也可在扩展面板右上角 “…” 菜单中找到“从 VSIX 安装”），选择该文件。
3. 打开任意 `*.mindmap` 文件，或在命令面板执行 **新建格点思维导图**。

### AI 工具（MCP 服务器）

需要 Node.js 16+。在 AI 工具的 MCP 配置里加入：

```json
{
  "mcpServers": {
    "grid-mindmap": {
      "command": "npx",
      "args": ["-y", "github:Littoe/MindMap_-"]
    }
  }
}
```

Claude Code 一行命令：

```bash
claude mcp add grid-mindmap -- npx -y github:Littoe/MindMap_-
```

或者作为 Claude Code 插件安装（同时带上技能说明）：

```
/plugin marketplace add Littoe/MindMap_-
/plugin install grid-mindmap@littoe-mindmap
```

然后直接对 AI 说：“把这份会议纪要整理成思维导图，保存为 meeting.mindmap”。

| MCP 工具 | 作用 |
| --- | --- |
| `mindmap_create` | 从 Markdown 大纲 / JSON 树自动排版生成 `.mindmap` |
| `mindmap_read` | 读取为文本大纲、CSV 或 JSON |
| `mindmap_add_nodes` | 在某节点下追加子节点（自动摆放、自动连线） |
| `mindmap_link` | 在两个节点之间加联系连线（注释、箭头、线型） |
| `mindmap_validate` | 检查重叠、重复 id、无效引用 |
| `mindmap_format` | 返回完整的文件格式说明 |

没有 MCP 的 AI 工具，可以把 [`skills/grid-mindmap/`](skills/grid-mindmap/) 放进它的技能 / 规则目录，AI 就会按格式直接手写 `.mindmap`。

## 三十秒上手

- **滚轮** 缩放，**按住空白** 拖动画布。
- **双击空白格** → 拖动铺开 → 松开，创建节点并输入文字。
- **单击节点** 展开描述，点描述框填写；点空白处自动收起。
- 鼠标移到节点上，从**四边中点的小圆点**拖到另一个节点，建立连线。
- **单击连线**：换线型 / 箭头、加注释并选左侧或右侧；蓝色虚线是备选路线，点一下即切换。
- 节点旁 **+** 拉出子节点，**−** 收起。
- 顶栏 **范围** 框定带颜色的区域；**锚点** 在空白格点插图钉。
- 右上角 **贴纸**：按住彩色圆点拖到画布上，写 8 字以内的文字。
- 顶栏 **导出**：画布导出、框架导出、部分导出、CSV，或复制为文本大纲发给 AI。

## 目录结构

```
src/                   画布核心（唯一源码，修改这里）
vscode-extension/      VS Code 系编辑器插件（media/ 由构建脚本生成）
chrome-extension/      Chrome / Edge 扩展，配合 Kimi 网页版（app/ 由构建脚本生成）
mcp-server/            MCP 服务器（零依赖，stdio）
skills/grid-mindmap/   AI 技能说明与文件格式（Claude / Cursor / Trae / WorkBuddy 通用）
.claude-plugin/        Claude Code 插件与插件市场清单
examples/              示例导图
dist/                  打包好的 .vsix
docs/                  需求规格说明、IDE 适配说明
presentation/          演示视频与展示 PPT
```

## 开发

```bash
npm run build     # 修改 src/ 后同步到两个扩展
npm run package   # 构建并打包 .vsix 到 dist/
npm test          # MCP 服务器冒烟测试
```

零第三方依赖，只需要 Node.js；打包 `.vsix` 时会通过 npx 临时下载 `@vscode/vsce`。

## 许可

[MIT](LICENSE)
