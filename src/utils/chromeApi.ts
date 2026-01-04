import { logger } from './logger';
export const requestChromeApi = <T, R>(message: T): Promise<R> => {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      logger.log('requestChromeApi', 'response', response);
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}