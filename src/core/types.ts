/**
 * Price type
 */
export enum PriceType {
  PRICE = 'price',
  FREE = 'free',
  NEGOTIABLE = 'negotiable',
  UNKNOWN = 'unknown'
}

/**
 * Location
 */
export interface Location {
  postalCode?: string | null;
  city?: string | null;
  mapUrl?: string | null;
}

/**
 * Category
 */
export interface Category {
  name: string;
  url: string;
  parent?: Category;
}

/**
 * Image
 */
export interface Image {
  url: string;
  position: number;
}

/**
 * Result of parsing a page
 */
export interface ParsedResult {
  source: string;
  url: string;
  id?: string | null;
  title?: string | null;
  description?: string | null;
  
  // Price
  priceType?: PriceType;
  price?: number | null;
  
  // Location
  location?: Location | null;
  
  // Images
  images?: Image[];
  
  // Category
  category?: Category | null;
  
  // Flags
  isActive?: boolean;
  seenCount?: number | null;
  isTopped?: boolean;
  toppedCount?: number | null;
  toppedUntil?: string | null;
  
  // Contacts
  name?: string | null;
  emailId?: string | null;
  phoneId?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  
  // Timestamps
  addedAt?: string | null;
  removedAt?: string | null;
  
  raw?: Record<string, any>;
  instructions?: InstructionsState | null;
}


export type InstructionsState = {
  issue: string;
  continue: (data: any) => Promise<ParsedResult>;
  meta?: {
    title?: string;
    message?: string;
  }
};

/**
 * Parser strategy interface
 * Each parser must implement this interface
 */
export interface ParserStrategy {
  id: string;
  canHandle(url: string): boolean;
  parse(url: string, extraData?: any): Promise<ParsedResult>;
  
  // Handlers for getting additional data
  getHandlers?(): DataHandler[];
}

/**
 * Context for executing handler
 */
export interface HandlerContext {
  url: string;
  html?: string;
  result: ParsedResult;
  data?: any;
}

export interface ContactInfo {
  name: string | null;
  emailId: string | null;
  phoneId: string | null;
}

/**
 * Result of handler execution
 */
export interface HandlerResult {
  success: boolean;
  data?: any;
  instructions?: {
    issue: string;
    continue: (data: any) => void;
    meta?: Record<string, any>;
  }
  error?: string;
}

/**
 * Handler for getting additional data
 */
export interface DataHandler {
  id: string;
  description: string;

  
  // Executes data retrieval
  execute(context?: HandlerContext): Promise<HandlerResult>;
}

/**
 * Messages between popup and background
 */
export interface FetchHtmlMessage {
  type: 'FETCH_HTML';
  url: string;
}

export interface FetchHtmlResponse {
  ok: boolean;
  html?: string;
  error?: string;
}

export interface GetCurrentTabMessage {
  type: 'GET_CURRENT_TAB';
}

export interface GetCurrentTabResponse {
  ok: boolean;
  url?: string;
  error?: string;
}

/**
 * Messages for getting cookies
 */
export interface GetCookiesMessage {
  type: 'GET_COOKIES';
  url: string;
}

export interface GetCookiesResponse {
  ok: boolean;
  cookies?: Record<string, string>;
  error?: string;
}

/**
 * Messages for executing handler requests
 */
export interface ExecuteHandlerMessage {
  type: 'EXECUTE_HANDLER';
  url: string;
  method: 'GET' | 'POST';
  body?: Record<string, any>;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
}

export interface ExecuteHandlerResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  cookies?: string[]; // Set-Cookie headers from response
}

/**
 * Messages for setting cookies
 */
export interface SetCookieMessage {
  type: 'SET_COOKIE';
  url: string;
  name: string;
  value: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: chrome.cookies.SameSiteStatus;
  expirationDate?: number;
}

export interface SetCookieResponse {
  ok: boolean;
  error?: string;
}

/**
 * Messages for setting cookies from Set-Cookie headers
 */
export interface SetCookiesFromHeadersMessage {
  type: 'SET_COOKIES_FROM_HEADERS';
  url: string;
  setCookieHeaders: string[];
}

export interface SetCookiesFromHeadersResponse {
  ok: boolean;
  setCount?: number;
  errors?: string[];
}

/**
 * Messages for working with storage (localStorage)
 */
export interface GetStorageMessage {
  type: 'GET_STORAGE';
  key: string;
}

export interface GetStorageResponse {
  ok: boolean;
  value?: any;
  error?: string;
}

export interface SetStorageMessage {
  type: 'SET_STORAGE';
  key: string;
  value: any;
}

export interface SetStorageResponse {
  ok: boolean;
  error?: string;
}

