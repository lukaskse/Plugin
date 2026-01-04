import type { 
  ParsedResult, 
  Location, 
  Category, 
  Image, 
  PriceType,
  ContactInfo,
  DataHandler,
  HandlerContext
} from '../../core/types';
import { PriceType as PriceTypeEnum } from '../../core/types';
import { BasePageParser } from './BasePageParser';
import { BazosPhoneHandler } from '../../handlers/BazosPhoneHandler';
import { textBySelector, allAttrsBySelector } from '../../utils/dom';

/**
 * Parser for ad pages (inzerat)
 * Example: https://nabytek.bazos.cz/inzerat/212688269/kuchyne-se-vsemi-spotrebici-345-x-150-cm.php
 */
export class InzeratPageParser implements BasePageParser {
  readonly pageType = 'inzerat';
  private phoneHandler: DataHandler;

  constructor() {
    this.phoneHandler = new BazosPhoneHandler();
  }

  canParse(url: string): boolean {
    return url.includes('/inzerat/');
  }

  async parse(doc: Document, url: string, extraData?: any): Promise<ParsedResult> {
    // Extract all ad data
    const id = this.extractId(doc, url);
    const title = this.extractTitle(doc);
    const description = this.extractDescription(doc);
    const { priceType, price } = this.extractPrice(doc);
    const images = this.extractImages(doc);
    const location = this.extractLocation(doc);
    const category = this.extractCategory(doc);
    const seenCount = this.extractSeenCount(doc);
    const { isTopped, toppedCount, toppedUntil } = this.extractToppedInfo(doc);
    const { name, emailId, phoneId } = this.extractContactInfo(doc);

    const baseResult: ParsedResult = {
      source: 'bazos',
      url,
      id,
      title,
      description,
      priceType,
      price,
      location,
      images,
      category,
      isActive: true,
      seenCount,
      isTopped,
      toppedCount,
      toppedUntil,
      name,
      emailId,
      phoneId,
      raw: {
        pageType: this.pageType,
        timestamp: new Date().toISOString(),
        fieldsCount: this.countNonNullFields({ id, title, description, price, location, images, category }),
      },
    };

    // Run handler to get phone number
    return this.runPhoneHandler(baseResult, url, extraData);
  }

  private async runPhoneHandler(baseResult: ParsedResult, url: string, data?: any): Promise<ParsedResult> {
    const ctx: HandlerContext = { result: baseResult, url, data };
    const handlerResult = await this.phoneHandler.execute(ctx);

    if (handlerResult.instructions) {
      return {
        ...baseResult,
        instructions: {
          issue: handlerResult.instructions.issue,
          continue: async (nextData: any) => {
            const merged = { ...(data ?? {}), ...(nextData ?? {}) };
            return this.runPhoneHandler(baseResult, url, merged);
          },
        },
      };
    }

    if (!handlerResult.success && handlerResult.error) {
      // Error is handled but doesn't interrupt parsing
    }

    return {
      ...baseResult,
      phoneNumber: handlerResult.data ?? null,
    };
  }

  // ==================== Extraction Methods ====================

  private extractId(doc: Document, url: string): string | null {
    const breadcrumbsText = textBySelector(doc, 'div.drobky b');
    if (breadcrumbsText) {
      const match = breadcrumbsText.match(/\d+$/);
      if (match) return match[0];
    }
    const urlMatch = url.match(/inzerat\/(\d+)/);
    if (urlMatch) return urlMatch[1];
    return null;
  }

  private extractTitle(doc: Document): string | null {
    return textBySelector(doc, 'h1.nadpisdetail') || textBySelector(doc, 'h1.nadpis') || null;
  }

  private extractDescription(doc: Document): string | null {
    const descriptionEl = doc.querySelector('div.popisdetail');
    if (!descriptionEl) return null;

    let description = '';
    const walker = doc.createTreeWalker(descriptionEl, NodeFilter.SHOW_TEXT);

    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim();
      if (text) description += text + ' ';
    }

    return description.trim() || null;
  }

  private extractPrice(doc: Document): { priceType: PriceType; price: number | null } {
    const priceElements = doc.querySelectorAll('.listadvlevo b');
    let priceText = '';

    for (const el of Array.from(priceElements)) {
      const text = el.textContent?.trim() || '';
      if (
        text.includes('Kč') ||
        text.toLowerCase().includes('zdarma') ||
        text.toLowerCase().includes('dohodou') ||
        /\d/.test(text)
      ) {
        priceText = text;
        break;
      }
    }

    if (!priceText) return { priceType: PriceTypeEnum.UNKNOWN, price: null };

    const lower = priceText.toLowerCase();
    if (lower.includes('zdarma')) return { priceType: PriceTypeEnum.FREE, price: 0 };
    if (lower.includes('dohodou')) return { priceType: PriceTypeEnum.NEGOTIABLE, price: null };

    const priceMatch = priceText.replace(/\s/g, '').match(/\d+/);
    if (priceMatch) return { priceType: PriceTypeEnum.PRICE, price: parseInt(priceMatch[0], 10) };

    return { priceType: PriceTypeEnum.UNKNOWN, price: null };
  }

  private extractImages(doc: Document): Image[] {
    const images: Image[] = [];

    const lazy = allAttrsBySelector(doc, 'img[data-flickity-lazyload]', 'data-flickity-lazyload');
    lazy.forEach((u, i) => {
      const cleanUrl = u.split('?')[0];
      images.push({ url: this.normalizeImageUrl(cleanUrl), position: i + 1 });
    });

    if (images.length === 0) {
      const regular = allAttrsBySelector(doc, '.carousel img, .obrazek img', 'src');
      regular.forEach((u, i) => {
        const cleanUrl = u.split('?')[0];
        images.push({ url: this.normalizeImageUrl(cleanUrl), position: i + 1 });
      });
    }

    return images;
  }

  private extractLocation(doc: Document): Location | null {
    const locationLink = Array.from(doc.querySelectorAll('a')).find((a) =>
      a.getAttribute('title')?.includes('Přibližná lokalita')
    );
    if (!locationLink) return null;

    const location: Location = {};

    const postalCodeText = locationLink.textContent?.trim().replace(/\s/g, '');
    if (postalCodeText && /^\d+$/.test(postalCodeText)) location.postalCode = postalCodeText;

    const cityLink = locationLink.nextElementSibling;
    if (cityLink && cityLink.tagName === 'A') location.city = cityLink.textContent?.trim() || null;

    location.mapUrl = locationLink.getAttribute('href') || null;

    return Object.keys(location).length > 0 ? location : null;
  }

  private extractCategory(doc: Document): Category | null {
    const breadcrumbLinks = Array.from(doc.querySelectorAll('div.drobky a'));
    const categoryLinks = breadcrumbLinks.slice(1);
    if (categoryLinks.length === 0) return null;

    let previous: Category | undefined;

    for (let i = 0; i < categoryLinks.length; i++) {
      const link = categoryLinks[i];
      const name = link.textContent?.trim();
      const url = link.getAttribute('href');
      if (!name || !url) continue;

      const category: Category = { name, url: this.normalizeUrl(url), parent: previous };

      if (i === categoryLinks.length - 1) return category;
      previous = category;
    }

    return previous || null;
  }

  private extractSeenCount(doc: Document): number | null {
    const seenText = Array.from(doc.querySelectorAll('td')).find((td) => td.textContent?.includes('lidí'))?.textContent;
    if (!seenText) return null;
    const match = seenText.match(/^\d+/);
    return match ? parseInt(match[0], 10) : null;
  }

  private extractToppedInfo(doc: Document): { isTopped: boolean; toppedCount: number | null; toppedUntil: string | null } {
    const topSpan = Array.from(doc.querySelectorAll('span.ztop')).find((span) => span.textContent?.includes('TOP'));
    if (!topSpan) return { isTopped: false, toppedCount: null, toppedUntil: null };

    const title = topSpan.getAttribute('title');
    let toppedCount: number | null = null;
    let toppedUntil: string | null = null;

    if (title) {
      const countMatch = title.match(/TOP (\d+)x/);
      if (countMatch) toppedCount = parseInt(countMatch[1], 10);

      const dateMatch = title.match(/(\d+\.\d+\.\s*\d+)/);
      if (dateMatch) toppedUntil = this.parseDate(dateMatch[1]);
    }

    return { isTopped: true, toppedCount, toppedUntil };
  }

  private extractContactInfo(doc: Document): ContactInfo {
    // Try to extract from hodnoceni.php link
    const linkInfo = this.extractContactInfoFromLink(doc);
    if (linkInfo.emailId && linkInfo.phoneId) return linkInfo;

    // Otherwise try form/onclick
    const actionInfo = this.extractContactInfoFromActionFormOrOnclick(doc);
    if (actionInfo.emailId && actionInfo.phoneId) return actionInfo;

    // Merge results
    return {
      name: linkInfo.name ?? actionInfo.name,
      emailId: linkInfo.emailId ?? actionInfo.emailId,
      phoneId: linkInfo.phoneId ?? actionInfo.phoneId,
    };
  }

  private extractContactInfoFromLink(doc: Document): ContactInfo {
    const clean = (s: string | null | undefined) =>
      (s ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

    let name: string | null = null;
    let emailId: string | null = null;
    let phoneId: string | null = null;

    const link = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="hodnoceni.php"]'))
      .find(a => {
        const href = a.getAttribute('href') ?? '';
        return /[?&]idmail=\d+/.test(href) && /[?&]idphone=\d+/.test(href);
      });

    if (!link) return { name, emailId, phoneId };

    const href = link.getAttribute('href') ?? '';

    try {
      const url = new URL(href, 'https://www.bazos.cz');
      emailId = url.searchParams.get('idmail');
      phoneId = url.searchParams.get('idphone');

      const jmeno = url.searchParams.get('jmeno');
      if (jmeno) name = clean(decodeURIComponent(jmeno));
    } catch {
      const m1 = href.match(/[?&]idmail=(\d+)/);
      const m2 = href.match(/[?&]idphone=(\d+)/);
      const m3 = href.match(/[?&]jmeno=([^&]+)/);

      if (m1) emailId = m1[1];
      if (m2) phoneId = m2[1];
      if (m3) {
        try {
          name = clean(decodeURIComponent(m3[1]));
        } catch {
          name = clean(m3[1]);
        }
      }
    }

    return { name, emailId, phoneId };
  }

  private extractContactInfoFromActionFormOrOnclick(doc: Document): ContactInfo {
    const clean = (s: string | null | undefined) =>
      (s ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

    const isDigits = (s: string | null) => !!s && /^\d+$/.test(s);

    const decodeCzechName = (raw: string): string => {
      let s = clean(raw);
      if (!s) return '';

      try {
        s = decodeURIComponent(s.replace(/\+/g, ' '));
      } catch {
        s = s.replace(/\+/g, ' ');
      }
      s = clean(s);

      const looksBroken = /Ã.|Â.|â.|ï»¿|�/.test(s);
      if (!looksBroken) return s;

      try {
        const bytes = new Uint8Array([...s].map(ch => ch.charCodeAt(0) & 0xff));
        const fixed = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const out = clean(fixed);
        if (out && out !== s) return out;
      } catch {
        // ignore
      }

      return s;
    };

    let name: string | null = null;
    let emailId: string | null = null;
    let phoneId: string | null = null;

    // Try form
    const form = doc.querySelector<HTMLFormElement>('form[name="formaction"]');
    if (form) {
      const action = clean(form.querySelector<HTMLInputElement>('#postaction')?.value);
      const v1 = clean(form.querySelector<HTMLInputElement>('#postv1')?.value);
      const v2 = clean(form.querySelector<HTMLInputElement>('#postv2')?.value);
      const v3raw = form.querySelector<HTMLInputElement>('#postv3')?.value ?? '';

      if (action === 'rating') {
        if (isDigits(v1)) emailId = v1;
        if (isDigits(v2)) phoneId = v2;

        const decodedName = decodeCzechName(v3raw);
        if (decodedName) name = decodedName;
      }
    }

    // Try onclick
    if (!emailId || !phoneId || !name) {
      const spans = Array.from(
        doc.querySelectorAll<HTMLSpanElement>('span[onclick*="odeslatakci"]')
      );

      for (const sp of spans) {
        const onclick = sp.getAttribute('onclick') ?? '';
        const parts = Array.from(onclick.matchAll(/'([^']*)'/g)).map(m => m[1]);
        if (parts.length < 4) continue;

        const action = parts[0];
        const eId = parts[1];
        const pId = parts[2];
        const nameRaw = parts[3];

        if (action !== 'rating') continue;
        if (!isDigits(eId) || !isDigits(pId)) continue;

        emailId ??= eId;
        phoneId ??= pId;

        if (!name) {
          const decodedName = decodeCzechName(nameRaw);
          if (decodedName) name = decodedName;
        }

        if (emailId && phoneId && name) break;
      }
    }

    return { name, emailId, phoneId };
  }

  // ==================== Helper Methods ====================

  private parseDate(dateStr: string): string | null {
    try {
      const cleaned = dateStr.trim().replace(/\s+/g, ' ');
      const match = cleaned.match(/(\d+)\.(\d+)\.\s*(\d+)/);
      if (!match) return null;

      const day = match[1].padStart(2, '0');
      const month = match[2].padStart(2, '0');
      const year = match[3];

      return `${year}-${month}-${day}T00:00:00.000Z`;
    } catch {
      return null;
    }
  }

  private normalizeImageUrl(url: string): string {
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return 'https://www.bazos.cz' + url;
    return url;
  }

  private normalizeUrl(url: string): string {
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return 'https://www.bazos.cz' + url;
    return url;
  }

  private countNonNullFields(obj: any): number {
    let count = 0;
    for (const key in obj) {
      const value = obj[key];
      if (value !== null && value !== undefined) {
        if (Array.isArray(value)) {
          if (value.length > 0) count++;
        } else if (typeof value === 'object') {
          if (Object.keys(value).length > 0) count++;
        } else {
          count++;
        }
      }
    }
    return count;
  }
}

