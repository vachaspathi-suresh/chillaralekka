// Supabase Edge Function: parse-receipt
// Secure server-side proxy for Google Gemini Flash Vision OCR
// Prevents Gemini API Key exposure in client-side code and enforces user authentication

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function getCorsHeaders(req: Request): Record<string, string> {
  const allowedEnv = Deno.env.get("ALLOWED_ORIGIN")?.trim();
  const reqOrigin = (req.headers.get("Origin") || "").trim().replace(/\/+$/, "");

  let allowOrigin = "*";
  if (allowedEnv) {
    const allowedList = allowedEnv
      .split(",")
      .map((o) => o.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    allowOrigin = allowedList.includes(reqOrigin) ? reqOrigin : allowedList[0];
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function parseCleanNumber(val: any): number {
  if (typeof val === "number") return isFinite(val) ? Math.abs(val) : 0;
  if (!val) return 0;
  const str = String(val)
    .replace(/(?:rs\.?|inr|₹|\$|€|\/-)/gi, "")
    .replace(/,/g, "")
    .trim();
  const match = str.match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;
  const num = parseFloat(match[0]);
  return !isNaN(num) && isFinite(num) ? Math.abs(num) : 0;
}

serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // 1. Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // 2. Enforce Authentication - caller MUST have an authorization header
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      console.warn("[parse-receipt] Missing Authorization header");
      return new Response(
        JSON.stringify({ error: "Missing authorization header. Please log in first." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(jwt);
    if (authError || !user) {
      console.warn("[parse-receipt] Auth error:", authError?.message);
      return new Response(
        JSON.stringify({ error: "Unauthorized access: invalid session token." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Enforce Per-User Rate Limit (21 scans per 24 hours) with inline pruning
    const DAILY_SCAN_LIMIT = 21;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (supabaseUrl && serviceRoleKey) {
      const adminClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count, error: countErr } = await adminClient
        .from("ocr_usage_logs")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("created_at", since24h);

      // Fail-open only if the table hasn't been migrated yet (avoids breaking existing prod)
      if (!countErr && typeof count === "number" && count >= DAILY_SCAN_LIMIT) {
        return new Response(
          JSON.stringify({
            error: `Daily scan limit reached (${DAILY_SCAN_LIMIT} scans per 24 hours). You can paste order text later or add the bill manually.`,
          }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!countErr) {
        await adminClient.from("ocr_usage_logs").insert({ user_id: user.id });

        // Inline cleanup (no cron needed): prune logs older than 7 days
        const cutoff7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        await adminClient.from("ocr_usage_logs").delete().lt("created_at", cutoff7d);
      }
    }

    // 4. Retrieve Server-Side Secret Key
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiApiKey) {
      console.error("[parse-receipt] GEMINI_API_KEY secret is not set!");
      return new Response(
        JSON.stringify({ error: "GEMINI_API_KEY is not configured on the server." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 4. Parse Request Body & Enforce Payload Limits
    const body = await req.json();
    const { imageBase64, mimeType = "image/jpeg", text } = body;

    if (!imageBase64 && !text) {
      return new Response(
        JSON.stringify({ error: "Missing receipt image or text payload." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Security bounds: Prevent payload flooding / memory exhaustion
    if (imageBase64 && typeof imageBase64 === "string" && imageBase64.length > 12_000_000) {
      return new Response(
        JSON.stringify({ error: "Receipt image exceeds 8MB limit. Please compress before uploading." }),
        { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (text && typeof text === "string" && text.length > 30_000) {
      return new Response(
        JSON.stringify({ error: "Pasted bill text exceeds maximum allowed length (30,000 chars)." }),
        { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const safeMimeTypes = ["image/jpeg", "image/png", "image/webp", "image/heic"];
    const targetMime = mimeType?.toLowerCase() === "image/jpg" 
      ? "image/jpeg" 
      : safeMimeTypes.includes(mimeType?.toLowerCase()) 
      ? mimeType.toLowerCase() 
      : "image/jpeg";

    const promptText = `You are an expert OCR receipt parser for Indian supermarket and grocery receipts (DMart, Ratnadeep, Reliance Smart, Blinkit, Zepto, Swiggy Instamart, More, Nature's Basket, local Kirana stores, etc.).

Analyze this receipt and extract:
1. "storeName": Supermarket or store name (e.g. "Ratnadeep Supermarket", "DMart", "Zepto", "Blinkit"). Default to "Supermarket" if not detected.
2. "date": Date in YYYY-MM-DD format if visible, or null.
3. "totalAmount": Final total payable amount as a positive number.
4. "items": Array of all individual purchased line items. For each line item extract:
   - "name": Clean item description (e.g., "Heritage Milk 500ml", "Aashirvaad Atta 5kg", "Lays Classic 50g", "Thums Up 750ml"). Clean up abbreviations.
   - "price": Total final price charged for this line item as a positive number.
   - "quantity": Number of units purchased (default to 1 if not shown).

CRITICAL RULES:
- Extract EVERY SINGLE purchased product, even if there are 30+ items.
- Do NOT include subtotal, total, CGST, SGST, GST summary, roundoff, or cash balance change lines as items.
- Remove all currency symbols (₹, Rs, INR).
- If discounts are printed, use the discounted final line price.
- Return ONLY a valid JSON object matching this schema:
{
  "storeName": string,
  "date": string | null,
  "totalAmount": number,
  "items": [
    {
      "name": string,
      "price": number,
      "quantity": number
    }
  ]
}`;

    const parts: any[] = [];
    if (imageBase64) {
      parts.push({ text: promptText });
      parts.push({
        inlineData: {
          mimeType: targetMime,
          data: imageBase64,
        },
      });
    } else {
      parts.push({ text: `${promptText}\n\nHere is the raw text from the bill or order:\n\n${text}` });
    }

    // 5. Call Gemini securely from server with resilient model fallback
    const supportedModels = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-flash-latest"];
    let geminiData: any = null;
    let lastErrorMsg = "";

    for (const model of supportedModels) {
      try {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          geminiApiKey.trim()
        )}`;

        const geminiRes = await fetch(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          }),
        });

        if (geminiRes.ok) {
          geminiData = await geminiRes.json();
          break;
        } else {
          const err = await geminiRes.json().catch(() => null);
          lastErrorMsg = err?.error?.message || `Gemini ${model} returned HTTP ${geminiRes.status}`;
          console.warn(`[parse-receipt] ${model} error:`, lastErrorMsg);
        }
      } catch (callErr: any) {
        lastErrorMsg = callErr?.message || "Network error contacting Gemini";
        console.warn(`[parse-receipt] Network error with ${model}:`, lastErrorMsg);
      }
    }

    if (!geminiData) {
      console.error("[parse-receipt] All models failed:", lastErrorMsg);
      return new Response(
        JSON.stringify({ error: lastErrorMsg || "Unable to reach Gemini models." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Extract text output from candidate parts (skipping thought/reasoning parts)
    const candidateParts = geminiData?.candidates?.[0]?.content?.parts || [];
    let textOutput = "";
    for (const part of candidateParts) {
      if (part.text && !part.thought) {
        textOutput += part.text;
      }
    }
    if (!textOutput && candidateParts.length > 0) {
      textOutput = candidateParts[candidateParts.length - 1]?.text || "";
    }

    if (!textOutput) {
      return new Response(
        JSON.stringify({ error: "Gemini did not return any readable content from the receipt." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Extract JSON between first brace/bracket and last brace/bracket
    let cleaned = textOutput.trim();
    if (cleaned.startsWith("```json")) {
      cleaned = cleaned.replace(/^```json/, "").replace(/```$/, "").trim();
    } else if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```/, "").replace(/```$/, "").trim();
    }

    const firstBrace = cleaned.indexOf("{");
    const firstBracket = cleaned.indexOf("[");
    const lastBrace = cleaned.lastIndexOf("}");
    const lastBracket = cleaned.lastIndexOf("]");

    let startIdx = -1;
    let endIdx = -1;

    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      startIdx = firstBrace;
      endIdx = lastBrace;
    } else if (firstBracket !== -1) {
      startIdx = firstBracket;
      endIdx = lastBracket;
    }

    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
      cleaned = cleaned.substring(startIdx, endIdx + 1);
    }

    let parsedJson: any = {};
    try {
      parsedJson = JSON.parse(cleaned);
    } catch (parseErr: any) {
      console.error("[parse-receipt] JSON parse error:", parseErr.message, "Cleaned:", cleaned.slice(0, 200));
      return new Response(
        JSON.stringify({ error: "Could not parse JSON from model output." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Normalize and unwrap output
    const root = Array.isArray(parsedJson) 
      ? { items: parsedJson } 
      : (parsedJson.receipt || parsedJson.bill || parsedJson.data || parsedJson);

    const storeName = root.storeName || root.store_name || root.store || root.vendor || root.merchant || "Supermarket";
    const date = root.date || root.billDate || root.bill_date || null;

    const rawItems = Array.isArray(root.items)
      ? root.items
      : Array.isArray(root.line_items)
      ? root.line_items
      : Array.isArray(root.products)
      ? root.products
      : Array.isArray(root.bill_items)
      ? root.bill_items
      : [];

    const items = rawItems
      .map((item: any) => ({
        name: String(item.name || item.item_name || item.description || item.title || "Grocery Item").trim(),
        price: parseCleanNumber(item.price || item.amount || item.total || item.cost || item.rate),
        quantity: Math.max(1, parseInt(item.quantity || item.qty || 1) || 1),
      }))
      .filter((item: any) => item.price > 0 && item.name.length > 0);

    const itemsSum = items.reduce((sum: number, i: any) => sum + i.price, 0);
    const parsedTotal = parseCleanNumber(root.totalAmount || root.total || root.total_amount || root.grand_total);
    const totalAmount = parsedTotal > 0 ? parsedTotal : itemsSum;

    // Fallback: If 0 items were segmented, provide a master item so user can split
    if (items.length === 0) {
      items.push({
        name: `${storeName} Bill`,
        price: totalAmount > 0 ? Math.round(totalAmount * 100) / 100 : 0,
        quantity: 1,
      });
    }

    const normalizedResult = {
      storeName,
      date,
      totalAmount: Math.round(totalAmount * 100) / 100,
      items,
    };

    return new Response(JSON.stringify(normalizedResult), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("[parse-receipt] Uncaught handler error:", err.message);
    return new Response(
      JSON.stringify({ error: err.message || "Internal server error processing receipt." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
