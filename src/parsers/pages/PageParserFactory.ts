import { BasePageParser } from './BasePageParser';
import { InzeratPageParser } from './InzeratPageParser';
import { HodnoceniPageParser } from './HodnoceniPageParser';

/**
 * Factory for creating parsers depending on page type
 */
export class PageParserFactory {
  private parsers: BasePageParser[];

  constructor() {
    // Register all available parsers
    this.parsers = [
      new InzeratPageParser(),
      new HodnoceniPageParser(),
      // Here you can add new parsers for other page types
    ];
  }

  /**
   * Returns appropriate parser for given URL
   */
  getParser(url: string): BasePageParser | null {
    for (const parser of this.parsers) {
      if (parser.canParse(url)) {
        return parser;
      }
    }
    return null;
  }

  /**
   * Determines page type by URL
   */
  getPageType(url: string): string | null {
    const parser = this.getParser(url);
    return parser ? parser.pageType : null;
  }

  /**
   * Returns list of all supported page types
   */
  getSupportedPageTypes(): string[] {
    return this.parsers.map(p => p.pageType);
  }
}

