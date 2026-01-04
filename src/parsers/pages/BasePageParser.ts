import type { ParsedResult } from '../../core/types';

/**
 * Base interface for parsers of specific page types
 */
export interface BasePageParser {
  /**
   * Page type that this parser handles
   */
  readonly pageType: string;

  /**
   * Whether this parser can handle the given URL
   */
  canParse(url: string): boolean;

  /**
   * Parses HTML document and returns result
   */
  parse(doc: Document, url: string, extraData?: any): Promise<ParsedResult>;
}

