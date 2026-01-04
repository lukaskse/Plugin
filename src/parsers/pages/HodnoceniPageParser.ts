import type { ParsedResult, ContactInfo, FetchHtmlMessage, FetchHtmlResponse } from '../../core/types';
import { BasePageParser } from './BasePageParser';
import { requestChromeApi } from '../../utils/chromeApi';
import { logger } from '../../utils/logger';
/**
 * Result of parsing hodnoceni page
 */
export interface HodnoceniResult extends ParsedResult {
  userRating?: {
    positiveCount: number;
    negativeCount: number;
    totalCount: number;
  };

  reviews?: Array<{
    author: string;
    authorEmailId: string | null;
    authorPhoneId: string | null;
    authorProfileUrl: string | null;
    date: string | null;
    rating: 'positive' | 'negative';
    text: string;
  }>;

  userAds?: Array<{
    id: string;
    title: string;
    url: string;
    price: string | null;
    imageUrl: string | null;
    location: string | null;
    addedDate: string | null;
  }>;
}

/**
 * Parser for user rating/review pages (hodnoceni)
 * Example: https://www.bazos.cz/hodnoceni.php?idmail=678759&idphone=256954&jmeno=Roman+%C4%8Capka
 */
export class HodnoceniPageParser implements BasePageParser {
  readonly pageType = 'hodnoceni';

  canParse(url: string): boolean {
    return url.includes('/hodnoceni.php');
  }

  async parse(doc: Document, url: string, extraData?: any): Promise<ParsedResult> {
    const contactInfo = this.extractContactInfoFromUrl(url);

    const firstPageReviews = this.extractReviews(doc) ?? [];
    const firstPageAds = this.extractUserAds(doc) ?? [];
    logger.log('[HodnoceniParser] First page reviews:', firstPageReviews.length);
    logger.log('[HodnoceniParser] First page ads:', firstPageAds.length);
    // Load everything through pagination, but return as a single final result
    const [allReviews, allUserAds] = await Promise.all([
      this.paginateAndMerge({
        baseUrl: url,
        param: 'crh',
        step: 5,
        first: firstPageReviews,
        parsePage: (d) => this.extractReviews(d) ?? [],
        getKey: (r) =>
          [
            r.authorEmailId ?? '',
            r.authorPhoneId ?? '',
            r.date ?? '',
            (r.text ?? '').slice(0, 200),
          ].join('|'),
        merge: (oldItem, newItem) => this.mergeReview(oldItem, newItem),
        maxPages: 50,
        delayMs: 250,
      }),
      this.paginateAndMerge({
        baseUrl: url,
        param: 'crz',
        step: 50,
        first: firstPageAds,
        parsePage: (d) => this.extractUserAds(d) ?? [],
        getKey: (a) => a.id || a.url,
        merge: (oldItem, newItem) => this.mergeAd(oldItem, newItem),
        maxPages: 50,
        delayMs: 250,
      }),
    ]);

    logger.log('[HodnoceniParser] All reviews:', allReviews.length);
    logger.log('[HodnoceniParser] All user ads:', allUserAds.length);

    const result: HodnoceniResult = {
      source: 'bazos',
      url,
      name: contactInfo.name,
      emailId: contactInfo.emailId,
      phoneId: contactInfo.phoneId,
      reviews: allReviews.length ? allReviews : undefined,
      userAds: allUserAds.length ? allUserAds : undefined,
      raw: {
        pageType: this.pageType,
        timestamp: new Date().toISOString(),
        reviewsCount: allReviews.length,
        adsCount: allUserAds.length,
        reviewsPagesLoaded: Math.max(1, Math.ceil(allReviews.length / 5)),
        adsPagesLoaded: Math.max(1, Math.ceil(allUserAds.length / 50)),
      },
    };

    return result;
  }

  // ------------------------------------------------------------
  // Pagination: dedup + merge, so "incomplete" duplicates are merged
  // ------------------------------------------------------------

  private async paginateAndMerge<T>(opts: {
    baseUrl: string;
    param: 'crh' | 'crz';
    step: number;
    first: T[];
    parsePage: (doc: Document) => T[];
    getKey: (item: T) => string;
    merge?: (oldItem: T, newItem: T) => T;
    maxPages?: number;
    delayMs?: number;
    totalLimit?: number;
  }): Promise<T[]> {
    const {
      baseUrl,
      param,
      step,
      first,
      parsePage,
      getKey,
      merge,
      maxPages = 30,
      delayMs = 250,
      totalLimit,
    } = opts;

    const order: string[] = [];
    const map = new Map<string, T>();

    const upsert = (items: T[]) => {
      let addedUnique = 0;

      for (const it of items) {
        const key = getKey(it);
        if (!key) continue;

        if (!map.has(key)) {
          map.set(key, it);
          order.push(key);
          addedUnique++;
        } else if (merge) {
          map.set(key, merge(map.get(key) as T, it));
        }

        if (totalLimit && map.size >= totalLimit) break;
      }

      return addedUnique;
    };

    upsert(first);

    // Do NOT exit, even if first is empty - otherwise pagination won't start at all
    let offset = step;
    let page = 1;
    let noNewUniquePagesInRow = 0;


    while (page <= maxPages) {
      if (totalLimit && map.size >= totalLimit) break;

      const urlObj = new URL(baseUrl);
      urlObj.searchParams.set(param, String(offset));
      const pageUrl = urlObj.toString();

      const htmlResp = await requestChromeApi<FetchHtmlMessage, FetchHtmlResponse>({
        type: 'FETCH_HTML',
        url: pageUrl,
      });

      if (!htmlResp.ok || !htmlResp.html) break;

      const pageDoc = new DOMParser().parseFromString(htmlResp.html, 'text/html');
      const items = parsePage(pageDoc) ?? [];

      if (items.length === 0) break;

      const added = upsert(items);

      // Stop by "no new unique items" (not by page length),
      // because the page may contain duplicates/nested cards.
      if (added === 0) noNewUniquePagesInRow++;
      else noNewUniquePagesInRow = 0;

      // if 2 pages in a row don't give new unique items - consider it the end
      if (noNewUniquePagesInRow >= 2) break;

      offset += step;
      page++;

      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    }

    return order.map((k) => map.get(k) as T);
  }

  private mergeReview(
    oldItem: NonNullable<HodnoceniResult['reviews']>[number],
    newItem: NonNullable<HodnoceniResult['reviews']>[number]
  ) {
    // Take more complete fields if one of them is empty
    return {
      author: oldItem.author || newItem.author,
      authorEmailId: oldItem.authorEmailId ?? newItem.authorEmailId,
      authorPhoneId: oldItem.authorPhoneId ?? newItem.authorPhoneId,
      authorProfileUrl: oldItem.authorProfileUrl ?? newItem.authorProfileUrl,
      date: oldItem.date ?? newItem.date,
      rating: oldItem.rating || newItem.rating,
      text: (oldItem.text && oldItem.text.length >= (newItem.text?.length ?? 0)) ? oldItem.text : newItem.text,
    };
  }

  private mergeAd(
    oldItem: NonNullable<HodnoceniResult['userAds']>[number],
    newItem: NonNullable<HodnoceniResult['userAds']>[number]
  ) {
    const pickBetterTitle = (a: string, b: string) => {
      const aa = (a ?? '').trim();
      const bb = (b ?? '').trim();
      if (!aa) return bb || 'Untitled';
      if (!bb) return aa || 'Untitled';
      // prefer longer and not "Untitled"
      if (aa.toLowerCase() === 'untitled' && bb.toLowerCase() !== 'untitled') return bb;
      if (bb.toLowerCase() === 'untitled' && aa.toLowerCase() !== 'untitled') return aa;
      return aa.length >= bb.length ? aa : bb;
    };

    const pickPrice = (a: string | null, b: string | null) => {
      if (a && a.includes('Kč')) return a;
      if (b && b.includes('Kč')) return b;
      return a ?? b ?? null;
    };

    return {
      id: oldItem.id || newItem.id,
      title: pickBetterTitle(oldItem.title, newItem.title),
      url: oldItem.url || newItem.url,
      price: pickPrice(oldItem.price, newItem.price),
      imageUrl: oldItem.imageUrl ?? newItem.imageUrl,
      location: oldItem.location ?? newItem.location,
      addedDate: oldItem.addedDate ?? newItem.addedDate,
    };
  }

  // ------------------------------------------------------------
  // Contact info from URL
  // ------------------------------------------------------------

  private extractContactInfoFromUrl(url: string): ContactInfo {
    const clean = (s: string | null | undefined) =>
      (s ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

    const decodeName = (raw: string) => {
      const s = clean(raw);
      if (!s) return null;
      try {
        return clean(decodeURIComponent(s.replace(/\+/g, ' ')));
      } catch {
        return clean(s.replace(/\+/g, ' '));
      }
    };

    let name: string | null = null;
    let emailId: string | null = null;
    let phoneId: string | null = null;

    try {
      const urlObj = new URL(url);
      emailId = urlObj.searchParams.get('idmail');
      phoneId = urlObj.searchParams.get('idphone');

      const jmeno = urlObj.searchParams.get('jmeno');
      if (jmeno) name = decodeName(jmeno);
    } catch {
      const m1 = url.match(/[?&]idmail=(\d+)/);
      const m2 = url.match(/[?&]idphone=(\d+)/);
      const m3 = url.match(/[?&]jmeno=([^&]+)/);

      if (m1) emailId = m1[1];
      if (m2) phoneId = m2[1];
      if (m3) name = decodeName(m3[1]);
    }

    return { name, emailId, phoneId };
  }

  // ------------------------------------------------------------
  // Reviews: stable + no duplicates + extract author id
  // ------------------------------------------------------------

  private extractReviews(doc: Document): HodnoceniResult['reviews'] {
    const clean = (s: string | null | undefined) =>
      (s ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

    const decodeName = (raw: string): string => {
      const s = clean(raw);
      if (!s) return '';
      try {
        return clean(decodeURIComponent(s.replace(/\+/g, ' ')));
      } catch {
        return clean(s.replace(/\+/g, ' '));
      }
    };

    const parseAuthorFromLink = (href: string): {
      authorEmailId: string | null;
      authorPhoneId: string | null;
      authorNameFromUrl: string | null;
      authorProfileUrl: string | null;
    } => {
      let authorEmailId: string | null = null;
      let authorPhoneId: string | null = null;
      let authorNameFromUrl: string | null = null;

      try {
        const u = new URL(href, 'https://www.bazos.cz');
        authorEmailId = u.searchParams.get('idmail');
        authorPhoneId = u.searchParams.get('idphone');
        const jmeno = u.searchParams.get('jmeno');
        if (jmeno) authorNameFromUrl = decodeName(jmeno);
        return {
          authorEmailId,
          authorPhoneId,
          authorNameFromUrl,
          authorProfileUrl: u.toString(),
        };
      } catch {
        const m1 = href.match(/[?&]idmail=(\d+)/);
        const m2 = href.match(/[?&]idphone=(\d+)/);
        const m3 = href.match(/[?&]jmeno=([^&]+)/);
        if (m1) authorEmailId = m1[1];
        if (m2) authorPhoneId = m2[1];
        if (m3) authorNameFromUrl = decodeName(m3[1]);
        return {
          authorEmailId,
          authorPhoneId,
          authorNameFromUrl,
          authorProfileUrl: href.startsWith('http')
            ? href
            : `https://www.bazos.cz${href.startsWith('/') ? '' : '/'}${href}`,
        };
      }
    };

    const getRating = (root: Element): 'positive' | 'negative' => {
      // In your HTML this is in .hodnoceniznamenko img[alt]
      const img = root.querySelector<HTMLImageElement>('.hodnoceniznamenko img[alt], img[alt], img[src]');
      const alt = (img?.getAttribute('alt') ?? '').toLowerCase();
      const src = (img?.getAttribute('src') ?? '').toLowerCase();

      if (alt.includes('záporn') || alt.includes('zaporn') || src.includes('minus') || src.includes('zaporn'))
        return 'negative';
      return 'positive';
    };

    const getDate = (root: Element): string | null => {
      // In your HTML: <div class="hodnocenidatum">28.12. 2025</div>
      const dateText =
        clean(root.querySelector('.hodnocenidatum')?.textContent) ||
        clean(root.textContent);

      const m = dateText.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{2,4})/);
      return m ? this.parseDate(`${m[1]}.${m[2]}.${m[3]}`) : null;
    };

    const getReviewText = (root: Element): string => {
      // Take exactly .popis - this is the most stable review text
      const popis = clean(root.querySelector('.popis')?.textContent);
      if (popis) return popis;

      // fallback: old approach "everything before Hodnocení od:"
      const full = clean(root.textContent);
      const idx = full.indexOf('Hodnocení od:');
      return idx >= 0 ? clean(full.slice(0, idx)) : full;
    };

    // ✅ 1) First try the correct reviews container (as in your HTML)
    let blocks = Array.from(doc.querySelectorAll<HTMLElement>('div.inzeraty.inzeratyflex'))
      .filter(el => clean(el.textContent).includes('Hodnocení od:'));

    // ✅ 2) fallback (if template is different): take .hodnocenitext as root
    if (blocks.length === 0) {
      blocks = Array.from(doc.querySelectorAll<HTMLElement>('.hodnocenitext'))
        .filter(el => clean(el.textContent).includes('Hodnocení od:'));
    }

    const reviews: NonNullable<HodnoceniResult['reviews']> = [];
    const seen = new Set<string>();

    const makeKey = (r: NonNullable<HodnoceniResult['reviews']>[number]) => {
      // key is stable enough:
      // author ids + date + first 200 characters of normalized text
      const textKey = (r.text ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
      return `${r.authorEmailId ?? ''}|${r.authorPhoneId ?? ''}|${r.date ?? ''}|${textKey}`;
    };

    for (const root of blocks) {
      const text = getReviewText(root);
      if (!text) continue;

      const authorLink = root.querySelector<HTMLAnchorElement>('a[href*="hodnoceni.php"]');

      let author = 'Anonymous';
      let authorEmailId: string | null = null;
      let authorPhoneId: string | null = null;
      let authorProfileUrl: string | null = null;

      if (authorLink) {
        const href = authorLink.getAttribute('href') ?? '';
        const parsed = parseAuthorFromLink(href);
        author = parsed.authorNameFromUrl || clean(authorLink.textContent) || author;
        authorEmailId = parsed.authorEmailId;
        authorPhoneId = parsed.authorPhoneId;
        authorProfileUrl = parsed.authorProfileUrl;
      } else {
        const b = root.querySelector('b, strong');
        author = clean(b?.textContent) || author;
      }

      if (author === 'Všechna hodnocení uživatele') continue;

      const date = getDate(root);
      const rating = getRating(root);

      const item = {
        author,
        authorEmailId,
        authorPhoneId,
        authorProfileUrl,
        date,
        rating,
        text,
      };

      const key = makeKey(item);
      if (seen.has(key)) continue;
      seen.add(key);

      reviews.push(item);
    }

    return reviews.length > 0 ? reviews : undefined;
  }





  // ------------------------------------------------------------
  // Ads: remove duplicate "card without price/location" (nested blocks)
  // ------------------------------------------------------------

  private extractUserAds(doc: Document): HodnoceniResult['userAds'] {
    const clean = (s: string | null | undefined) =>
      (s ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

    const titleLinks = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="/inzerat/"]'))
      .filter(a => clean(a.textContent).length >= 3); // header links

    const extractIdFromUrl = (fullUrl: string): string => {
      let m = fullUrl.match(/\/inzerat\/(\d+)\//);
      if (m) return m[1];
      m = fullUrl.match(/\/inzerat\/(\d+)/);
      return m ? m[1] : '';
    };

    const findCardRoot = (link: HTMLAnchorElement): Element => {
      // Card on bazos = .inzeraty (inside it .inzeratycena, .inzeratylok)
      const card = link.closest('div.inzeraty');
      if (card) return card;

      // fallback: go up (if layout is different)
      let el: Element | null = link;
      for (let i = 0; i < 25 && el; i++) {
        const p = el.parentElement as Element | null;
        if (!p) break;
        if (p.querySelector('.inzeratycena, .inzeratylok')) return p;
        el = p;
      }

      return link.parentElement ?? link;
    };

    const extractPrice = (root: Element): string | null => {
      // 0) Bazos: price in .inzeratycena
      const byClass = root.querySelector<HTMLElement>('.inzeratycena');
      if (byClass) {
        const t = clean(byClass.textContent);
        if (t) return t;
      }

      // 1) other variants as before
      const els = Array.from(root.querySelectorAll<HTMLElement>('.cena, span[class*="cena"], b, strong'));
      for (const el of els) {
        const t = clean(el.textContent);
        if (t.includes('Kč')) return t;
      }

      const text = clean(root.textContent);
      const m = text.match(/(\d[\d\s.]{1,20})\s*Kč/);
      return m ? clean(m[0]) : null;
    };


    const extractLocation = (root: Element): string | null => {
      // 0) Bazos: location in .inzeratylok
      const loc = root.querySelector<HTMLElement>('.inzeratylok');
      if (loc) {
        // <br> gives line break - clean() will turn it into space
        const t = clean(loc.textContent);
        if (t) return t; // "Brno 625 00"
      }

      // 1) your old fallback
      const text = clean(root.textContent);

      const mCityZip = text.match(/([A-Za-zÀ-ž .'-]{2,40})\s*(\d{3}\s*\d{2})/);
      if (mCityZip) return clean(`${mCityZip[1]} ${mCityZip[2]}`);

      const mZip = text.match(/\b\d{3}\s*\d{2}\b/);
      if (mZip) return clean(mZip[0]);

      const nodes = Array.from(root.querySelectorAll<HTMLElement>('span, div, td'));
      for (const el of nodes) {
        const t = clean(el.textContent);
        if (!t) continue;
        if (t.includes('Kč')) continue;
        if (t.length > 45) continue;
        if (/\[\s*\d{1,2}\.\s*\d{1,2}\.\s*\d{2,4}\s*\]/.test(t)) continue;
        if (/top/i.test(t)) continue;

        if (/\b\d{3}\s*\d{2}\b/.test(t)) return t;
      }

      return null;
    };


    const extractImageUrl = (root: Element): string | null => {
      const img = root.querySelector<HTMLImageElement>('img[src], img[data-src], img[data-original]');
      if (!img) return null;

      const src =
        img.getAttribute('src') ||
        img.getAttribute('data-src') ||
        img.getAttribute('data-original') ||
        '';

      const u = this.normalizeImageUrl(src);
      return u || null;
    };

    const extractAddedDate = (root: Element): string | null => {
      const t = clean(root.textContent);
      const m = t.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{2,4})/);
      if (!m) return null;
      return this.parseDate(`${m[1]}.${m[2]}.${m[3]}`);
    };

    // Dedup + merge, so if a duplicate is found - collect full info
    const map = new Map<string, NonNullable<HodnoceniResult['userAds']>[number]>();
    const order: string[] = [];

    for (const a of titleLinks) {
      const href = a.getAttribute('href');
      if (!href) continue;

      const fullUrl = this.normalizeUrl(href);
      const id = extractIdFromUrl(fullUrl);
      if (!id) continue;

      const root = findCardRoot(a);
      logger.log('ROOT classes:', (root).className);
      logger.log('PRICE node:', !!root.querySelector('.inzeratycena'));
      logger.log('LOC node:', !!root.querySelector('.inzeratylok'));;
      const title =
        clean(a.textContent) ||
        clean(a.getAttribute('title')) ||
        clean(a.querySelector('img')?.getAttribute('alt')) ||
        'Untitled';

      const item: NonNullable<HodnoceniResult['userAds']>[number] = {
        id,
        title,
        url: fullUrl,
        price: extractPrice(root),
        imageUrl: extractImageUrl(root),
        location: extractLocation(root),
        addedDate: extractAddedDate(root),
      };

      if (!map.has(id)) {
        map.set(id, item);
        order.push(id);
      } else {
        map.set(id, this.mergeAd(map.get(id)!, item));
      }
    }

    const ads = order.map(id => map.get(id)!);
    return ads.length ? ads : undefined;
  }


  // ------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------

  private keepSmallestElements<T extends Element>(elements: T[]): T[] {
    // Remove elements that contain another element with the same marker inside (nested duplicates)
    const set = new Set(elements);
    return elements.filter((el) => {
      let p = el.parentElement;
      while (p) {
        if (set.has(p as any)) return false; // if there is an ancestor in the list - el is nested, discard it
        p = p.parentElement;
      }
      return true;
    });
  }

  private parseDate(dateStr: string): string | null {
    try {
      const cleaned = dateStr.trim().replace(/\s+/g, ' ');
      const m = cleaned.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{2,4})/);
      if (!m) return null;

      const day = m[1].padStart(2, '0');
      const month = m[2].padStart(2, '0');
      const yearRaw = m[3];
      const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;

      return `${year}-${month}-${day}T00:00:00.000Z`;
    } catch {
      return null;
    }
  }

  private normalizeImageUrl(url: string): string {
    if (!url) return '';
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return 'https://www.bazos.cz' + url;
    return url;
  }

  private normalizeUrl(url: string): string {
    if (!url) return '';
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return 'https://www.bazos.cz' + url;
    return url;
  }
}
