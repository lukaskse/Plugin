/**
 * Utilities for working with DOM
 * Help safely extract data from HTML
 */

/**
 * Extracts text from first found element by selector
 */
export function textBySelector(
  doc: Document | Element,
  selector: string
): string | null {
  try {
    const element = doc.querySelector(selector);
    if (!element) return null;
    
    const text = element.textContent?.trim() || null;
    return text === '' ? null : text;
  } catch (error) {
    console.error(`Error extracting text by selector "${selector}":`, error);
    return null;
  }
}

/**
 * Extracts attribute value from first found element
 */
export function attrBySelector(
  doc: Document | Element,
  selector: string,
  attrName: string
): string | null {
  try {
    const element = doc.querySelector(selector);
    if (!element) return null;
    
    const value = element.getAttribute(attrName);
    return value?.trim() || null;
  } catch (error) {
    console.error(`Error extracting attribute "${attrName}" by selector "${selector}":`, error);
    return null;
  }
}

/**
 * Extracts attribute values from all found elements
 */
export function allAttrsBySelector(
  doc: Document | Element,
  selector: string,
  attrName: string
): string[] {
  try {
    const elements = doc.querySelectorAll(selector);
    const values: string[] = [];
    
    elements.forEach(element => {
      const value = element.getAttribute(attrName);
      if (value?.trim()) {
        values.push(value.trim());
      }
    });
    
    return values;
  } catch (error) {
    console.error(`Error extracting attributes "${attrName}" by selector "${selector}":`, error);
    return [];
  }
}

/**
 * Extracts text from all found elements
 */
export function allTextsBySelector(
  doc: Document | Element,
  selector: string
): string[] {
  try {
    const elements = doc.querySelectorAll(selector);
    const texts: string[] = [];
    
    elements.forEach(element => {
      const text = element.textContent?.trim();
      if (text) {
        texts.push(text);
      }
    });
    
    return texts;
  } catch (error) {
    console.error(`Error extracting texts by selector "${selector}":`, error);
    return [];
  }
}

