/**
 * Utility for logging to page console
 * Logs are output to current tab console, not popup
 */

type LogLevel = 'log' | 'warn' | 'error' | 'info' | 'debug';

interface LogMessage {
  __LOG__: true;
  source: string;
  level: LogLevel;
  args: any[];
}

/**
 * Sends log to content script for output to page console
 */
function sendLogToPage(level: LogLevel, source: string, ...args: any[]): void {
  // Always output to popup console for debugging
  const consoleMethod = console[level] as (...args: any[]) => void;
  if (typeof consoleMethod === 'function') {
    consoleMethod(`[${source}]`, ...args);
  }
  
  // Try to send via injection script (more reliable)
  injectLogDirectly(level, source, args);
  
  // Also try to send via message (in case injection doesn't work)
  sendMessageWithRetry(level, source, args, 2);
}

/**
 * Injects code directly into page for logging
 */
function injectLogDirectly(level: LogLevel, source: string, args: any[]): void {
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0]?.id) return;

      const tabId = tabs[0].id;

      // Inject code via world: 'MAIN' to access page console
      chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: (levelParam: string, sourceParam: string, ...argsParam: any[]) => {
          const colors: Record<string, string> = {
            log: 'color:#4CAF50;font-weight:bold;',
            info: 'color:#2196F3;font-weight:bold;',
            warn: 'color:#FF9800;font-weight:bold;',
            error: 'color:#F44336;font-weight:bold;',
            debug: 'color:#9E9E9E;font-weight:bold;'
          };
          
          const level = levelParam as LogLevel;
          const source = sourceParam;
          const args = argsParam;
          const color = colors[level] || colors.log;
          const prefix = `%c[EXT:${source}]`;
          const consoleMethod = (console as any)[level] || console.log;
          if (typeof consoleMethod === 'function') {
            consoleMethod(prefix, color, ...args);
          } else {
            console.log(prefix, color, ...args);
          }
        },
        args: [level, source, ...args]
      } as any).catch((error) => {
        // If injection doesn't work, try via message
        console.debug(`[Logger] Injection failed:`, error);
      });
    });
  } catch (error) {
    console.debug(`[Logger] Injection error:`, error);
  }
}

/**
 * Sends message with retry attempts
 */
function sendMessageWithRetry(level: LogLevel, source: string, args: any[], retries: number): void {
  if (retries <= 0) {
    console.warn(`[Logger] Failed to send log after all attempts`);
    return;
  }

  try {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0]?.id) {
        console.warn(`[Logger] No active tab found`);
        return;
      }

      const tabId = tabs[0].id;
      
      // Serialize arguments
      const serializedArgs = args.map(arg => {
        if (typeof arg === 'object' && arg !== null) {
          try {
            return JSON.parse(JSON.stringify(arg, (key, value) => {
              // Handle special types
              if (value instanceof Error) {
                return { message: value.message, stack: value.stack, name: value.name };
              }
              return value;
            }));
          } catch {
            return String(arg);
          }
        }
        return arg;
      });

      const message: LogMessage = {
        __LOG__: true,
        source,
        level,
        args: serializedArgs
      };

      // Send message
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) {
          // If error - try again after a short delay
          console.warn(`[Logger] Attempt ${4 - retries}:`, chrome.runtime.lastError.message);
          setTimeout(() => {
            sendMessageWithRetry(level, source, args, retries - 1);
          }, 100);
        } else {
          // Successfully sent
          console.debug(`[Logger] Log successfully sent to content script`);
        }
      });
    });
  } catch (error) {
    console.warn(`[Logger] Error sending log:`, error);
    if (retries > 1) {
      setTimeout(() => {
        sendMessageWithRetry(level, source, args, retries - 1);
      }, 100);
    }
  }
}

/**
 * Logger for extension
 */
export const logger = {
  log: (source: string, ...args: any[]) => {
    sendLogToPage('log', source, ...args);
  },
  
  info: (source: string, ...args: any[]) => {
    sendLogToPage('info', source, ...args);
  },
  
  warn: (source: string, ...args: any[]) => {
    sendLogToPage('warn', source, ...args);
  },
  
  error: (source: string, ...args: any[]) => {
    sendLogToPage('error', source, ...args);
  },
  
  debug: (source: string, ...args: any[]) => {
    sendLogToPage('debug', source, ...args);
  }
};

