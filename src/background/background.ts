import type {
  FetchHtmlMessage,
  FetchHtmlResponse,
  GetCurrentTabResponse,
  GetCookiesMessage,
  GetCookiesResponse,
  ExecuteHandlerMessage,
  ExecuteHandlerResponse,
  SetCookieMessage,
  SetCookieResponse,
  SetCookiesFromHeadersMessage,
  SetCookiesFromHeadersResponse,
  GetStorageMessage,
  GetStorageResponse,
  SetStorageMessage,
  SetStorageResponse,
} from '../core/types';

/**
 * Background Service Worker
 * Handles HTML fetching, current tab URL, cookies, handler HTTP calls and extension storage.
 */

const FETCH_TIMEOUT = 15000; // 15 seconds

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  console.log('[Background] onMessage', message);

  if (message.type === 'FETCH_HTML') {
    handleFetchHtml(message as FetchHtmlMessage).then(sendResponse);
    return true;
  }

  if (message.type === 'GET_CURRENT_TAB') {
    handleGetCurrentTab().then(sendResponse);
    return true;
  }

  if (message.type === 'GET_COOKIES') {
    handleGetCookies(message as GetCookiesMessage).then(sendResponse);
    return true;
  }

  if (message.type === 'EXECUTE_HANDLER') {
    handleExecuteHandler(message as ExecuteHandlerMessage).then(sendResponse);
    return true;
  }

  if (message.type === 'SET_COOKIE') {
    handleSetCookie(message as SetCookieMessage).then(sendResponse);
    return true;
  }

  if (message.type === 'SET_COOKIES_FROM_HEADERS') {
    handleSetCookiesFromHeaders(message as SetCookiesFromHeadersMessage).then(sendResponse);
    return true;
  }

  if (message.type === 'GET_STORAGE') {
    handleGetStorage(message as GetStorageMessage).then(sendResponse);
    return true;
  }

  if (message.type === 'SET_STORAGE') {
    handleSetStorage(message as SetStorageMessage).then(sendResponse);
    return true;
  }

  return false;
});

/**
 * Fetches HTML for a given URL.
 */
async function handleFetchHtml(message: FetchHtmlMessage): Promise<FetchHtmlResponse> {
  const { url } = message;

  try {
    console.log(`[Background] Fetching HTML: ${url}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        credentials: 'include',
        redirect: 'follow',
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        return { ok: false, error: `HTTP error: ${response.status} ${response.statusText}` };
      }

      const html = await response.text();
      if (!html || html.trim().length === 0) {
        return { ok: false, error: 'Empty HTML response' };
      }

      console.log(`[Background] HTML fetched successfully (${html.length} chars)`);
      return { ok: true, html };
    } catch (fetchError: any) {
      clearTimeout(timeoutId);

      if (fetchError.name === 'AbortError') {
        return { ok: false, error: `Request timeout (${FETCH_TIMEOUT / 1000}s)` };
      }

      throw fetchError;
    }
  } catch (error: any) {
    console.error('[Background] HTML fetch error:', error);
    return { ok: false, error: error.message || 'Unknown fetch error' };
  }
}

/**
 * Returns the active tab URL.
 */
async function handleGetCurrentTab(): Promise<GetCurrentTabResponse> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.url) {
      return { ok: false, error: 'Failed to get active tab URL' };
    }

    return { ok: true, url: tab.url };
  } catch (error: any) {
    console.error('[Background] Current tab error:', error);
    return { ok: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Reads cookies for a URL. Uses fallback by domain/root-domain if needed.
 */
async function handleGetCookies(message: GetCookiesMessage): Promise<GetCookiesResponse> {
  try {
    const inputUrl = message.url;
    const u = new URL(inputUrl);
    const normalizedUrl = u.origin + '/';

    console.log('[Background] handleGetCookies', normalizedUrl);

    // 1) Try exact URL scope
    let list = await chrome.cookies.getAll({ url: normalizedUrl });

    // 2) Fallback: domain
    if (!list || list.length === 0) {
      list = await chrome.cookies.getAll({ domain: u.hostname });
    }

    // 3) Fallback: root domain (e.g. bazos.cz)
    if (!list || list.length === 0) {
      const parts = u.hostname.split('.');
      const root = parts.slice(-2).join('.');
      list = await chrome.cookies.getAll({ domain: root });
    }

    const cookiesObj: Record<string, string> = {};
    list.forEach((cookie) => {
      cookiesObj[cookie.name] = cookie.value;
    });

    return { ok: true, cookies: cookiesObj };
  } catch (error: any) {
    console.error('[Background] Cookies error:', error);
    return { ok: false, error: error.message || 'Unknown cookies error' };
  }
}

/**
 * Executes a handler request (GET/POST) with cookie support.
 * Supports body as string or object.
 */
export async function handleExecuteHandler(
  message: ExecuteHandlerMessage,
): Promise<ExecuteHandlerResponse<any>> {
  try {
    const { url, method, body, headers, cookies } = message;
    console.log(`[Background] Executing handler request: ${method} ${url}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);

    // Build headers
    const requestHeaders: Record<string, string> = { ...(headers ?? {}) };

    // NOTE: In MV3, setting Cookie header may be restricted / ignored.
    // Keep it if you want, but don't rely on it.
    if (cookies && Object.keys(cookies).length > 0) {
      const cookieString = Object.entries(cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
      requestHeaders['Cookie'] = cookieString;
    }

    // Build body
    let requestBody: BodyInit | undefined = undefined;

    if (method === 'POST' && body !== undefined && body !== null) {
      const contentType = requestHeaders['Content-Type'] || requestHeaders['content-type'] || '';
      const isForm = typeof contentType === 'string' && contentType.includes('x-www-form-urlencoded');

      if (typeof body === 'string') {
        requestBody = body;
      } else if (isForm && typeof body === 'object') {
        requestBody = Object.entries(body as Record<string, any>)
          .filter(([, v]) => v !== undefined && v !== null && String(v).length > 0)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&');
      } else {
        requestBody = JSON.stringify(body);
      }
    }

    try {
      const response = await fetch(url, {
        method,
        headers: requestHeaders,
        body: requestBody,
        signal: controller.signal,
        credentials: 'include',
        redirect: 'follow',
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        return { ok: false, error: `HTTP error: ${response.status} ${response.statusText}` };
      }

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : await response.text();

      console.log('[Background] Handler request finished successfully');
      return {
        ok: true,
        data,
      };
    } catch (fetchError: any) {
      clearTimeout(timeoutId);

      if (fetchError?.name === 'AbortError') {
        return { ok: false, error: `Request timeout (${FETCH_TIMEOUT / 1000}s)` };
      }
      throw fetchError;
    }
  } catch (error: any) {
    console.error('[Background] Handler execution error:', error);
    return { ok: false, error: error?.message || 'Unknown handler error' };
  }
}

/**
 * Sets a single cookie.
 */
async function handleSetCookie(message: SetCookieMessage): Promise<SetCookieResponse> {
  try {
    const { url, name, value, domain, path, secure, httpOnly, sameSite, expirationDate } = message;

    const urlObj = new URL(url);

    const cookieDetails: chrome.cookies.SetDetails = {
      url,
      name,
      value,
      domain: domain || urlObj.hostname,
      path: path || '/',
      secure: secure !== undefined ? secure : urlObj.protocol === 'https:',
      httpOnly: httpOnly || false,
      sameSite: sameSite || 'lax',
    };

    if (expirationDate) cookieDetails.expirationDate = expirationDate;

    await chrome.cookies.set(cookieDetails);
    return { ok: true };
  } catch (error: any) {
    console.error('[Background] Set cookie error:', error);
    return { ok: false, error: error.message || 'Unknown set cookie error' };
  }
}

/**
 * Parses a Set-Cookie header into chrome.cookies.SetDetails.
 */
function parseSetCookieHeader(setCookieHeader: string, url: string): chrome.cookies.SetDetails | null {
  try {
    const urlObj = new URL(url);

    const parts = setCookieHeader.split(';').map((p) => p.trim());
    const [nameValue] = parts;
    const [name, value] = nameValue.split('=').map((p) => p.trim());

    if (!name || value === undefined) return null;

    const cookieDetails: chrome.cookies.SetDetails = {
      url,
      name,
      value,
      domain: urlObj.hostname,
      path: '/',
      secure: urlObj.protocol === 'https:',
      httpOnly: false,
      sameSite: 'lax',
    };

    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      const [keyRaw, valRaw] = part.split('=').map((p) => p.trim());
      const key = (keyRaw || '').toLowerCase();
      const val = valRaw;

      if (key === 'domain') cookieDetails.domain = val || urlObj.hostname;
      else if (key === 'path') cookieDetails.path = val || '/';
      else if (key === 'expires') {
        const date = new Date(val);
        if (!isNaN(date.getTime())) cookieDetails.expirationDate = Math.floor(date.getTime() / 1000);
      } else if (key === 'max-age') {
        const maxAge = parseInt(val, 10);
        if (!isNaN(maxAge)) cookieDetails.expirationDate = Math.floor(Date.now() / 1000) + maxAge;
      } else if (key === 'secure') cookieDetails.secure = true;
      else if (key === 'httponly') cookieDetails.httpOnly = true;
      else if (key === 'samesite') {
        const ss = (val || '').toLowerCase();
        if (ss === 'strict') cookieDetails.sameSite = 'strict';
        else if (ss === 'lax') cookieDetails.sameSite = 'lax';
        else if (ss === 'none') cookieDetails.sameSite = 'no_restriction';
      }
    }

    return cookieDetails;
  } catch (e) {
    console.error('[Background] Set-Cookie parse error:', e);
    return null;
  }
}

/**
 * Sets cookies from a list of Set-Cookie headers.
 */
async function handleSetCookiesFromHeaders(
  message: SetCookiesFromHeadersMessage
): Promise<SetCookiesFromHeadersResponse> {
  try {
    const { url, setCookieHeaders } = message;

    const errors: string[] = [];
    let setCount = 0;

    for (const header of setCookieHeaders) {
      const cookieDetails = parseSetCookieHeader(header, url);

      if (!cookieDetails) {
        errors.push(`Failed to parse Set-Cookie: ${header}`);
        continue;
      }

      try {
        await chrome.cookies.set(cookieDetails);
        setCount++;
      } catch (error: any) {
        errors.push(`Failed to set cookie ${cookieDetails.name}: ${error.message}`);
      }
    }

    return { ok: true, setCount, errors: errors.length > 0 ? errors : undefined };
  } catch (error: any) {
    console.error('[Background] Set cookies error:', error);
    return { ok: false, errors: [error.message || 'Unknown error'] };
  }
}

/**
 * Reads a value from extension storage.
 */
async function handleGetStorage(message: GetStorageMessage): Promise<GetStorageResponse> {
  try {
    const { key } = message;
    console.log(`[Background] Reading storage key: ${key}`);

    const result = await chrome.storage.local.get(key);
    return { ok: true, value: result[key] };
  } catch (error: any) {
    console.error('[Background] Storage get error:', error);
    return { ok: false, error: error.message || 'Unknown storage get error' };
  }
}

/**
 * Writes a value to extension storage.
 */
async function handleSetStorage(message: SetStorageMessage): Promise<SetStorageResponse> {
  try {
    const { key, value } = message;
    console.log(`[Background] Writing storage key: ${key}`);

    await chrome.storage.local.set({ [key]: value });
    return { ok: true };
  } catch (error: any) {
    console.error('[Background] Storage set error:', error);
    return { ok: false, error: error.message || 'Unknown storage set error' };
  }
}

console.log('[Background] Service Worker started');
