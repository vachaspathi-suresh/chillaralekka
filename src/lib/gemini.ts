/**
 * Receipt OCR Client (Server-Side Proxy via Supabase Edge Function)
 * Keeps GEMINI_API_KEY strictly on the server — never exposed in the browser bundle.
 */

import { getSupabaseClient } from './supabase';
import { sanitizeText } from '../utils/security';

export interface ParsedReceiptItem {
  name: string;
  price: number;
  quantity?: number;
}

export interface ParsedReceiptResult {
  storeName: string;
  date: string | null;
  totalAmount: number;
  items: ParsedReceiptItem[];
  rawSummary?: string;
}

/**
 * Helper to safely extract positive numeric values from numbers or currency strings.
 * Handles: "₹1,250.00", "Rs. 450.50", "45.00 INR", "120/-", 150
 */
export function parseCleanNumber(val: any): number {
  if (typeof val === 'number') return isFinite(val) ? Math.abs(val) : 0;
  if (!val) return 0;
  const str = String(val)
    .replace(/(?:rs\.?|inr|₹|\$|€|\/-)/gi, '')
    .replace(/,/g, '')
    .trim();
  const match = str.match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;
  const num = parseFloat(match[0]);
  return !isNaN(num) && isFinite(num) ? Math.abs(num) : 0;
}

/**
 * Compress an image file to max dimensions and quality to ensure fast upload
 */
export const compressImageForOcr = async (
  file: File | Blob,
  maxDimension = 1600,
  quality = 0.85
): Promise<{ base64: string; mimeType: string }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Failed to get canvas context'));
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.split(',')[1];
        resolve({ base64, mimeType: 'image/jpeg' });
      };
      img.onerror = () => reject(new Error('Failed to load image for compression'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
};

async function invokeParseReceipt(payload: {
  imageBase64?: string;
  mimeType?: string;
  text?: string;
}): Promise<ParsedReceiptResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured. Receipt scanning requires an active connection.');
  }

  const { data, error } = await supabase.functions.invoke('parse-receipt', {
    body: payload,
  });

  if (error) {
    let message = error.message || 'Error processing receipt via server.';
    try {
      const ctx = (error as any).context;
      if (ctx && typeof ctx.json === 'function') {
        const body = await ctx.json();
        if (body?.error) message = body.error;
      }
    } catch {
      // fall back to generic error.message
    }
    throw new Error(message);
  }

  if (!data) {
    throw new Error('Empty response received from receipt scanner.');
  }

  if (data.error) {
    throw new Error(data.error);
  }

  return cleanAndFormatParsedReceipt(data);
}

/**
 * Parse a receipt image via the authenticated Supabase Edge Function (`parse-receipt`)
 */
export const parseReceiptImage = async (
  base64Data: string,
  mimeType: string
): Promise<ParsedReceiptResult> => {
  return invokeParseReceipt({ imageBase64: base64Data, mimeType });
};

/**
 * Parse pasted bill text via the authenticated Supabase Edge Function (`parse-receipt`)
 */
export const parseReceiptText = async (rawText: string): Promise<ParsedReceiptResult> => {
  return invokeParseReceipt({ text: rawText });
};

/**
 * Validate, clean, and normalize JSON returned by the Edge Function
 */
export function cleanAndFormatParsedReceipt(input: string | any): ParsedReceiptResult {
  let parsed: any;
  if (typeof input === 'string') {
    let cleaned = input.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json/, '').replace(/```$/, '').trim();
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```/, '').replace(/```$/, '').trim();
    }

    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }

    try {
      parsed = JSON.parse(cleaned);
    } catch {
      throw new Error('Failed to parse structured JSON from receipt output.');
    }
  } else {
    parsed = input;
  }

  const root = parsed.receipt || parsed.bill || parsed.data || parsed;

  const rawStoreName = root.storeName || root.store_name || root.store || root.vendor || root.merchant || 'Supermarket';
  const storeName = sanitizeText(rawStoreName, 80) || 'Supermarket';
  const date = typeof root.date === 'string' && root.date ? root.date.trim() : null;

  const rawItems = Array.isArray(root.items)
    ? root.items
    : Array.isArray(root.line_items)
    ? root.line_items
    : Array.isArray(root.products)
    ? root.products
    : Array.isArray(root.bill_items)
    ? root.bill_items
    : [];

  const items: ParsedReceiptItem[] = rawItems
    .map((item: any) => ({
      name: sanitizeText(String(item.name || item.item_name || item.description || item.title || 'Grocery Item'), 100),
      price: parseCleanNumber(item.price || item.amount || item.total || item.cost || item.rate),
      quantity: Math.max(1, parseInt(item.quantity || item.qty) || 1),
    }))
    .filter((i: ParsedReceiptItem) => i.price > 0 && i.name.length > 0);

  const itemsSum = items.reduce((sum, item) => sum + item.price, 0);
  const parsedTotal = parseCleanNumber(root.totalAmount || root.total || root.total_amount || root.grand_total);
  const totalAmount = parsedTotal > 0 ? parsedTotal : itemsSum;

  // Fallback: Always ensure at least 1 item is returned so the user can review and split
  if (items.length === 0) {
    items.push({
      name: `${storeName} Bill`,
      price: totalAmount > 0 ? Math.round(totalAmount * 100) / 100 : 0,
      quantity: 1,
    });
  }

  return {
    storeName,
    date,
    totalAmount: Math.round(totalAmount * 100) / 100,
    items,
  };
}
