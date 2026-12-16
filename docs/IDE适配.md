# IDE 与 AI 工具适配说明

格点思维导图以三种形态交付，覆盖不同类型的工具：

| 形态 | 目录 | 适用 |
| --- | --- | --- |
| 编辑器插件（`.vsix`） | `vscode-extension/` → `dist/` | 基于 VS Code 的编辑器：Cursor、Trae、VS Code、CodeBuddy IDE、Windsurf、VSCodium 等 |
| 浏览器扩展 | `chrome-extension/` | Kimi 网页版，以及任意网页旁的侧边栏 |
| MCP 服务器 + 技能 | `mcp-server/`、`skills/` | 会调用工具的 AI：Claude Code、Claude Desktop、WorkBuddy、Kimi CLI、Trae / Cursor 智能体等 |

三种形态读写同一种 `.mindmap` 文件（UTF-8 JSON，格式见 [skills/grid-mindmap/FORMAT.md](../skills/grid-mindmap/FORMAT.md)）：AI 通过 MCP 生成的文件，可以直接在编辑器插件里打开继续画。

---

## 1. 编辑器插件

插件声明的最低版本是 VS Code 1.74，只用到自定义编辑器和 webview 这两项标准能力，因此在各种 VS Code 衍生编辑器中都能运行。

### Cursor

1. `Ctrl+Shift+P` → **Extensions: Install from VSIX...** → 选择 `dist/grid-mindmap-0.4.0.vsix`。
2. 或在终端执行：`cursor --install-extension dist/grid-mindmap-0.4.0.vsix`。
3. 安装后执行 `Developer: Reload Window`。

### Trae

1. 打开左侧扩展面板，点右上角 “…” → **从 VSIX 安装**（英文界面为 *Install from VSIX*），选择 `.vsix` 文件。
2. 也可以 `Ctrl+Shift+P` → **Extensions: Install from VSIX...**。
3. 如果命令行里有 `trae` 命令：`trae --install-extension dist/grid-mindmap-0.4.0.vsix`。

### VS Code / CodeBuddy IDE / Windsurf / VSCodium

同上：命令面板执行 **Extensions: Install from VSIX...**，或使用各自的命令行 `code` / `windsurf` / `codium` 加 `--install-extension`。

### 使用

- 打开任意 `*.mindmap` 文件即进入画布；命令面板 **新建格点思维导图** 创建新文件。
- 每次编辑都会写回文件（标记为未保存），`Ctrl+S` 保存；撤销 / 重做走编辑器自身的撤销栈。
- 想看原始 JSON：在文件上右键 → **打开方式…** → **文本编辑器**。
- 导出 CSV / PDF / PNG 时弹出系统保存对话框。

---

## 2. Kimi 网页版（浏览器扩展）

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启 **开发者模式**。
2. **加载已解压的扩展程序** → 选择 `chrome-extension` 文件夹。
3. 打开 kimi.com，点页面右下角的“导图”按钮或工具栏扩展图标，画布在侧边栏打开。
4. 与 Kimi 协作：
   - **导出 → 复制为文本大纲**，粘贴给 Kimi 分析；
   - 让 Kimi 按 [FORMAT.md](../skills/grid-mindmap/FORMAT.md) 生成 `.mindmap` JSON，保存后用顶栏 **打开** 导入。

需要 Chrome / Edge 116 及以上（侧边栏 API）。Kimi 桌面客户端不能加载浏览器扩展，请用网页版。

---

## 3. AI 工具（MCP 服务器）

MCP 服务器零依赖，只需要 Node.js 16+。它在**当前工作目录**下读写 `.mindmap` 文件（可用环境变量 `MINDMAP_ROOT` 指定其他目录）。

### 通用配置

大多数支持 MCP 的工具都接受这段 JSON（放进各自的 MCP 设置里）：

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

如果已经把仓库克隆到本地，也可以直接指向脚本（更快，不需要联网）：

```json
{
  "mcpServers": {
    "grid-mindmap": {
      "command": "node",
      "args": ["D:/path/to/MindMap_-/mcp-server/index.js"]
    }
  }
}
```

### Claude Code

```bash
# 方式一：只加 MCP 工具
claude mcp add grid-mindmap -- npx -y github:Littoe/MindMap_-

# 方式二：作为插件安装（MCP 工具 + 技能说明），在 Claude Code 里输入
/plugin marketplace add Littoe/MindMap_-
/plugin install grid-mindmap@littoe-mindmap
```

只想要技能、不要 MCP：把 `skills/grid-mindmap` 复制到 `~/.claude/skills/`（全局）或项目的 `.claude/skills/`。

### Claude Desktop

编辑 `claude_desktop_config.json`（设置 → 开发者 → 编辑配置），加入上面的“通用配置”，重启 Claude Desktop。Claude Desktop 没有固定的工作目录，建议加上 `"env": { "MINDMAP_ROOT": "D:/我的导图" }`，并在对话里使用相对路径。

### WorkBuddy

在 WorkBuddy 的 MCP 设置中添加服务器，粘贴“通用配置”（不同版本的菜单名称可能略有不同）。如果 WorkBuddy 支持技能，也可以导入 `skills/grid-mindmap` 文件夹。生成的 `.mindmap` 文件可以在装了插件的 Cursor / Trae / CodeBuddy 中打开查看。

### Kimi CLI 等命令行智能体

在其 MCP 配置文件里加入“通用配置”即可。没有 MCP 支持时，把 `skills/grid-mindmap/SKILL.md` 和 `FORMAT.md` 的内容作为提示词或规则提供给它。

### Trae / Cursor 智能体

- **Cursor**：设置 → MCP → 添加，或在项目里创建 `.cursor/mcp.json` 写入“通用配置”。技能可放到 `~/.cursor/skills/grid-mindmap/`。
- **Trae**：在智能体的 MCP 设置中手动添加，粘贴“通用配置”。也可以把 `SKILL.md` 内容放进项目规则（如 `.trae/rules/`）。

### 工具一览

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `mindmap_create` | `path`、`outline` 或 `tree`、`overwrite?` | 从 Markdown 大纲 / JSON 树自动排版生成文件 |
| `mindmap_read` | `path`、`format?`（`outline` / `csv` / `json`） | 读取导图 |
| `mindmap_add_nodes` | `path`、`parent?`、`nodes` | 在某节点下追加子节点（按 id 或标题匹配） |
| `mindmap_link` | `path`、`from`、`to`、`label?`、`arrow?`、`style?` | 建立联系连线 |
| `mindmap_validate` | `path` 或 `content` | 检查格式 |
| `mindmap_format` | — | 返回文件格式说明 |

大纲写法：`#` 标题或缩进列表（每级 2 个空格）；“文字：描述”会拆成节点标题与描述；第一层分支自动配色。画布最多 3 级父子关系，更深的层级会改用普通连线挂在上级旁边。

### 示例对话

> 把下面的需求整理成思维导图，保存为 `需求.mindmap`，第一层按模块分。
>
> 读一下 `需求.mindmap`，在“导出”下面加上 PNG 和 CSV 两个子节点，再把“用户”和“画布”连起来，注释写“最常用”。

---

## 4. 不装任何插件

用浏览器直接打开 `src/index.html`：数据自动保存在浏览器本地，可通过 **打开 / 保存** 与 `.mindmap` 文件互通。
