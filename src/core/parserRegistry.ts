import type { ParserStrategy } from './types';
import { BazosParser } from '../parsers/BazosParser';

/**
 * Parser registry
 * Manages all available parsing strategies
 */
class ParserRegistry {
  private parsers: ParserStrategy[] = [];

  constructor() {
    // Register all parsers here
    this.register(new BazosParser());
    
    // Add new parsers like this:
    // this.register(new AnotherParser());
  }

  /**
   * Registers a new parser
   */
  register(parser: ParserStrategy): void {
    if (this.parsers.some(p => p.id === parser.id)) {
      console.warn(`Parser with id "${parser.id}" is already registered`);
      return;
    }
    this.parsers.push(parser);
    console.log(`Parser "${parser.id}" registered`);
  }

  /**
   * Finds appropriate parser for URL
   */
  getParserForUrl(url: string): ParserStrategy | null {
    const parser = this.parsers.find(p => p.canHandle(url));
    return parser || null;
  }

  /**
   * Returns list of all available parsers
   */
  getAvailableParsers(): string[] {
    return this.parsers.map(p => p.id);
  }
}

// Singleton registry instance
export const parserRegistry = new ParserRegistry();

