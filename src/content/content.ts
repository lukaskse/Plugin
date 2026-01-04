// src/content/content.ts
/**
 * Content Script for outputting logs to page console
 * Receives logs from popup/background and outputs them to current page console
 */

// Test log when content script loads
console.log('%c[EXT:ContentScript]', 'color:#4CAF50;font-weight:bold;', 'Content script loaded and ready to receive logs');

// Notify background of readiness
chrome.runtime.sendMessage({ type: 'CONTENT_SCRIPT_READY' }).catch(() => {
  // Ignore errors if background doesn't respond
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.__LOG__) {
    try {
      const { source, level = 'log', args } = msg;
      
      // Choose color depending on level
      const colors: Record<string, string> = {
        log: 'color:#4CAF50;font-weight:bold;',
        info: 'color:#2196F3;font-weight:bold;',
        warn: 'color:#FF9800;font-weight:bold;',
        error: 'color:#F44336;font-weight:bold;',
        debug: 'color:#9E9E9E;font-weight:bold;'
      };
      
      const color = colors[level] || colors.log;
      const prefix = `%c[EXT:${source}]`;
      
      // Output to page console
      const consoleMethod = console[level as keyof Console] as (...args: any[]) => void;
      if (typeof consoleMethod === 'function') {
        consoleMethod(prefix, color, ...args);
      } else {
        console.log(prefix, color, ...args);
      }
      
      sendResponse({ success: true });
    } catch (error) {
      console.error('[EXT:ContentScript] Error outputting log:', error);
      sendResponse({ success: false, error: String(error) });
    }
  }
  
  return true; // Async response
});
