import type { ParserStrategy, ParsedResult, FetchHtmlMessage, FetchHtmlResponse } from '../core/types';
import { requestChromeApi } from '../utils/chromeApi';
import { PageParserFactory } from './pages/PageParserFactory';

/**
 * Main parser for Bazos.cz
 * Uses Strategy pattern to delegate parsing to specific page parsers
 */
export class BazosParser implements ParserStrategy {
  id = 'bazos';
  private pageParserFactory: PageParserFactory;

  constructor() {
    this.pageParserFactory = new PageParserFactory();
  }

  canHandle(url: string): boolean {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname.includes('bazos.cz');
    } catch {
      return false;
    }
  }

  async parse(url: string, extraData?: any): Promise<ParsedResult> {
    // Get HTML
    const htmlResp = await requestChromeApi<FetchHtmlMessage, FetchHtmlResponse>({
      type: 'FETCH_HTML',
      url,
    });

    if (!htmlResp.ok || !htmlResp.html) {
      throw new Error(htmlResp.error || 'Failed to fetch HTML');
    }

    // Parse HTML to DOM
    const doc = new DOMParser().parseFromString(htmlResp.html, 'text/html');

    // Get appropriate parser for this page type
    const pageParser = this.pageParserFactory.getParser(url);

    if (!pageParser) {
      throw new Error(`No parser found for URL: ${url}`);
    }

    // Delegate parsing to specific parser
    return await pageParser.parse(doc, url, extraData);
  }

  /**
   * Returns list of supported page types
   */
  getSupportedPageTypes(): string[] {
    return this.pageParserFactory.getSupportedPageTypes();
  }

  /**
   * Determines page type by URL
   */
  getPageType(url: string): string | null {
    return this.pageParserFactory.getPageType(url);
  }
}
