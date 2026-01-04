// =========================
// handlers/BazosPhoneHandler.ts
// =========================

import type {
  DataHandler,
  HandlerContext,
  HandlerResult,
  ExecuteHandlerMessage,
  ExecuteHandlerResponse,
  GetCookiesMessage,
  GetCookiesResponse,
} from '../core/types';
import { requestChromeApi } from '../utils/chromeApi';
import { logger } from '../utils/logger';


type BazosHtmlState =
  | { kind: 'PHONE_FOUND'; phone: string | null }
  | { kind: 'UNKNOWN' };



function classifyBazosHtml(html: string): BazosHtmlState {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // 1) Phone found
  const phoneLink = doc.querySelector('a.teldetail[href^="tel:"]') as HTMLAnchorElement | null;
  if (phoneLink) {
    const phone =
      phoneLink.textContent?.trim() ||
      phoneLink.getAttribute('href')?.replace('tel:', '').trim() ||
      '';
    if (phone) return { kind: 'PHONE_FOUND', phone };
  }
  return { kind: 'UNKNOWN' };
}

async function getCookiesForUrl(url: string) {
  const cookiesResponse = await requestChromeApi<GetCookiesMessage, GetCookiesResponse>({
    type: 'GET_COOKIES',
    url,
  });
  return cookiesResponse.ok ? (cookiesResponse.cookies ?? {}) : {};
}



export class BazosPhoneHandler implements DataHandler {
  id = 'bazos-phone';
  description = 'Fetches seller phone number via Bazos API';

  async execute(context: HandlerContext): Promise<HandlerResult> {
    const { result, url } = context;


    // Base origin
    const urlObj = new URL(url);
    const baseUrl = `${urlObj.protocol}//${urlObj.hostname}`;

    const idi = result.id;
    const idphone = result.phoneId;


    let cookiesBefore = await getCookiesForUrl(url);
    // 0) If there's no bkod and no phone — request phone
    if (!cookiesBefore['bkod']) {
      return {
        success: true,
        data: null,
      };
    }

    logger.log('BazosPhoneHandler', 'requesting phone');
    // 2) Make request (either trigger SMS for the first time, or send klic, or bkod already exists)
    const response = await requestChromeApi<ExecuteHandlerMessage, ExecuteHandlerResponse<any>>({
      type: 'EXECUTE_HANDLER',
      url: `${baseUrl}/ad-phone.php`,
      method: 'POST',
      body: {
        idi: String(idi ?? ''),
        idphone: String(idphone ?? ''),
      },
      // Don't rely on Cookie header, but let it be (if allowed)
      ...(cookiesBefore && cookiesBefore['bkod'] ? { cookies: { bkod: cookiesBefore['bkod'] } } : {}),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });

    if (!response.ok) {
      return { success: false, error: response.error || 'Failed to fetch phone number' };
    }
    logger.log('BazosPhoneHandler', 'response', response);
    // 3) After request, re-read cookies from cookie store (bkod might have appeared)
   

    // 5) HTML typical
    if (typeof response.data === 'string') {
      const state = classifyBazosHtml(response.data);

      if (state.kind === 'PHONE_FOUND') {
        return { success: true, data: state.phone };
      }

      return { success: false, error: `Unknown Bazos response` };
    }

    return { success: false, error: 'Unexpected response type from Bazos' };
  }
}
