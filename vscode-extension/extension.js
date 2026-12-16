// VS Code 系编辑器（Cursor / Trae / VS Code / CodeBuddy / Windsurf 等）插件入口：把 *.mindmap 文件用格点画布打开编辑。
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const VIEW_TYPE = 'gridMindmap.editor';

const EMPTY_DOC = { app: 'grid-mindmap', version: 1, grid: 24, nodes: [], links: [], stickers: [], ranges: [], anchor: null };

const EXPORT_FILTERS = {
  '.csv': { 'CSV 表格': ['csv'] },
  '.pdf': { 'PDF 文档': ['pdf'] },
  '.png': { 'PNG 图片': ['png'] },
  '.mindmap': { '格点思维导图': ['mindmap'] },
};

function getHtml(webview, extensionUri) {
  const mediaDir = vscode.Uri.joinPath(extensionUri, 'media');
  let html = fs.readFileSync(path.join(mediaDir.fsPath, 'index.html'), 'utf8');
  // 带上文件修改时间，避免 webview 继续使用升级前缓存的旧脚本
  html = html.replace(/(src|href)="(?!https?:|data:|#)([^"]+)"/g, (_, attr, file) => {
    let stamp = '';
    try { stamp = String(Math.floor(fs.statSync(path.join(mediaDir.fsPath, file)).mtimeMs)); } catch (_) { /* 忽略 */ }
    const uri = webview.asWebviewUri(vscode.Uri.joinPath(mediaDir, file));
    return `${attr}="${stamp ? uri.with({ query: 'v=' + stamp }) : uri}"`;
  });
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data: blob:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource}`,
    `font-src ${webview.cspSource}`,
  ].join('; ');
  return html.replace('<head>', `<head>\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`);
}

class MindmapEditorProvider {
  constructor(context) {
    this.context = context;
  }

  resolveCustomTextEditor(document, panel) {
    const webview = panel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    webview.html = getHtml(webview, this.context.extensionUri);

    let lastWritten = null;

    const parse = () => {
      const text = document.getText();
      if (!text.trim()) return null;
      try {
        return JSON.parse(text);
      } catch (_) {
        return undefined;
      }
    };

    const changeSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== document.uri.toString()) return;
      if (document.getText() === lastWritten) return;
      const doc = parse();
      if (doc !== undefined) webview.postMessage({ type: 'update', doc });
    });
    panel.onDidDispose(() => changeSub.dispose());

    webview.onDidReceiveMessage(async (m) => {
      switch (m.type) {
        case 'ready': {
          const doc = parse();
          if (doc === undefined) vscode.window.showWarningMessage('该文件不是有效的格点思维导图 JSON，已按空白画布打开。');
          webview.postMessage({ type: 'init', doc: doc || null });
          break;
        }
        case 'change': {
          const text = JSON.stringify(m.doc, null, 2);
          if (text === document.getText()) break;
          lastWritten = text;
          const edit = new vscode.WorkspaceEdit();
          edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
          await vscode.workspace.applyEdit(edit);
          break;
        }
        case 'export': {
          const ext = path.extname(m.name).toLowerCase();
          const dir = vscode.Uri.joinPath(document.uri, '..');
          const target = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.joinPath(dir, m.name),
            filters: EXPORT_FILTERS[ext] || {},
          });
          if (!target) break;
          await vscode.workspace.fs.writeFile(target, Buffer.from(m.base64, 'base64'));
          vscode.window.showInformationMessage(`已导出：${target.fsPath}`);
          break;
        }
        case 'open': {
          const picked = await vscode.window.showOpenDialog({
            canSelectMany: false,
            filters: { '格点思维导图': ['mindmap', 'json'] },
          });
          let text = null;
          if (picked && picked[0]) text = Buffer.from(await vscode.workspace.fs.readFile(picked[0])).toString('utf8');
          webview.postMessage({ type: 'openResult', text });
          break;
        }
        case 'copy':
          await vscode.env.clipboard.writeText(m.text || '');
          break;
        case 'undo':
          await vscode.commands.executeCommand('undo');
          break;
        case 'redo':
          await vscode.commands.executeCommand('redo');
          break;
        default:
      }
    });
  }
}

async function createNew() {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  const base = folder ? folder.uri : vscode.Uri.file(require('os').homedir());
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(base, '未命名思维导图.mindmap'),
    filters: { '格点思维导图': ['mindmap'] },
  });
  if (!target) return;
  await vscode.workspace.fs.writeFile(target, Buffer.from(JSON.stringify(EMPTY_DOC, null, 2), 'utf8'));
  await vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE);
}

function activate(context) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new MindmapEditorProvider(context), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('gridMindmap.new', createNew),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
