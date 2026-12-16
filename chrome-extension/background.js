// 点击工具栏图标或 Kimi 页面上的“导图”按钮时，打开侧边栏画布。
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'gm-open-panel' || !sender.tab) return false;
  chrome.sidePanel
    .open({ tabId: sender.tab.id })
    .then(() => sendResponse({ ok: true }))
    .catch(() => {
      chrome.tabs.create({ url: chrome.runtime.getURL('app/index.html?full=1') });
      sendResponse({ ok: false });
    });
  return true;
});
