import { validateGtin } from "../gtin.js";
import { AuditFinding, ChannelLintContext, ChannelSpec, FeedRecord } from "../types.js";

const GMC_REQUIRED_FIELDS = [
  "id",
  "title",
  "description",
  "link",
  "image_link",
  "availability",
  "price"
] as const;

const GMC_VALID_AVAILABILITY = new Set([
  "in_stock",
  "out_of_stock",
  "preorder",
  "backorder"
]);

const AVAILABILITY_FIX_MAP: Record<string, string> = {
  "in stock": "in_stock",
  "out of stock": "out_of_stock",
  "pre_order": "preorder",
  "pre-order": "preorder",
  "pre order": "preorder",
  "back_order": "backorder",
  "back order": "backorder"
};

const PROMO_TITLE_RE = /\b(free\s+shipping|best\s+seller|buy\s+now|limited\s+time|\d+%\s*off|on\s+sale|discount|promo\s+code|cheap)\b/i;

const APPAREL_HINT_RE = /\b(apparel|clothing|shoes|footwear|shirts|t-shirts|dresses|pants|jeans|jackets|coats|hoodies|socks|activewear|outerwear|swimwear|sneakers|boots)\b|^(166|1604|187|212|204|2271)\b/i;

const ISO_4217_ZERO_DECIMALS = new Set([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW",
  "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF"
]);

const ISO_4217_THREE_DECIMALS = new Set([
  "BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"
]);

const ISO_4217_TWO_DECIMALS = new Set([
  "AED", "AFN", "ALL", "AMD", "ANG", "AOA", "ARS", "AUD", "AWG", "AZN",
  "BAM", "BBD", "BDT", "BGN", "BMD", "BND", "BOB", "BRL", "BSD", "BTN",
  "BWP", "BYN", "BZD", "CAD", "CDF", "CHF", "CNH", "CNY", "COP", "CRC",
  "CUP", "CVE", "CZK", "DKK", "DOP", "DZD", "EGP", "ERN", "ETB", "EUR",
  "FJD", "FKP", "GBP", "GEL", "GHS", "GIP", "GMD", "GTQ", "GYD", "HKD",
  "HNL", "HTG", "HUF", "IDR", "ILS", "INR", "IRR", "JMD", "KES", "KGS",
  "KHR", "KPW", "KYD", "KZT", "LAK", "LBP", "LKR", "LRD", "LSL", "MAD",
  "MDL", "MGA", "MKD", "MMK", "MNT", "MOP", "MRU", "MUR", "MVR", "MWK",
  "MXN", "MYR", "MZN", "NAD", "NGN", "NIO", "NOK", "NPR", "NZD", "PAB",
  "PEN", "PGK", "PHP", "PKR", "PLN", "QAR", "RON", "RSD", "RUB", "SAR",
  "SBD", "SCR", "SDG", "SEK", "SGD", "SHP", "SLE", "SOS", "SRD", "SSP",
  "STN", "SVC", "SYP", "SZL", "THB", "TJS", "TMT", "TOP", "TRY", "TTD",
  "TWD", "TZS", "UAH", "USD", "UYU", "UZS", "VED", "VES", "WST", "XCD",
  "XCG", "YER", "ZAR", "ZMW", "ZWG", "ZWL"
]);

export function getCurrencyDecimals(currency: string): 0 | 2 | 3 | null {
  const code = currency.trim().toUpperCase();
  if (ISO_4217_ZERO_DECIMALS.has(code)) return 0;
  if (ISO_4217_THREE_DECIMALS.has(code)) return 3;
  if (ISO_4217_TWO_DECIMALS.has(code)) return 2;
  return null;
}

export interface ParsedPrice {
  amount: number;
  minorUnits: number;
  decimals: 0 | 2 | 3;
  currency: string;
}

export function parseFeedPrice(raw: string): ParsedPrice | null {
  const trimmed = raw.trim();
  const m = /^(\d+)(?:\.(\d+))?\s+([A-Z]{3})$/.exec(trimmed);
  if (!m) return null;
  const intStr = m[1];
  const fracStr = m[2] ?? "";
  const currency = m[3];

  const decimals = getCurrencyDecimals(currency);
  if (decimals === null) return null;
  if (fracStr.length > decimals) return null;

  const scale = decimals === 0 ? 1 : decimals === 2 ? 100 : 1000;
  const intVal = Number(intStr);
  const fracVal = decimals === 0 ? 0 : Number(fracStr.padEnd(decimals, "0"));
  if (!Number.isSafeInteger(intVal) || !Number.isSafeInteger(fracVal)) return null;

  const minorUnits = intVal * scale + fracVal;
  if (!Number.isSafeInteger(minorUnits) || minorUnits <= 0) return null;

  const amount = minorUnits / scale;
  return { amount, minorUnits, decimals, currency };
}

const STRICT_ISO8601_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Strictly parses GMC ISO-8601 date/datetime strings.
 * Per Google Merchant Center spec, timestamps without an explicit timezone suffix default to UTC.
 */
export function parseGmcIsoDate(raw: string): number | null {
  const s = raw.trim();
  const m = STRICT_ISO8601_RE.exec(s);
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = m[4] !== undefined ? Number(m[4]) : 0;
  const minute = m[5] !== undefined ? Number(m[5]) : 0;
  const second = m[6] !== undefined ? Number(m[6]) : 0;
  const ms = m[7] !== undefined ? Number(m[7].padEnd(3, "0")) : 0;
  const tz = m[8];

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  // Validate real calendar date (rejects e.g. 2026-02-30)
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return null;
  }

  if (!tz || tz === "Z") {
    return utcMs;
  }

  const sign = tz[0] === "+" ? 1 : -1;
  const tzDigits = tz.slice(1).replace(":", "");
  const offHours = Number(tzDigits.slice(0, 2));
  const offMins = Number(tzDigits.slice(2, 4));
  if (offHours > 23 || offMins > 59) return null;

  const offsetMs = sign * (offHours * 60 + offMins) * 60_000;
  return utcMs - offsetMs;
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function isAllCapsSpam(title: string): boolean {
  const letters = title.replace(/[^a-zA-Z]/g, "");
  if (letters.length < 10) return false;
  const upper = letters.replace(/[^A-Z]/g, "");
  return upper.length / letters.length >= 0.85;
}

export const gmcChannelSpec: ChannelSpec = {
  id: "gmc",
  name: "Google Merchant Center (2026)",
  supportedFormats: ["xml", "tsv", "csv", "jsonl"],

  validateRecord(record: FeedRecord, ctx: ChannelLintContext): AuditFinding[] {
    const findings: AuditFinding[] = [];
    const f = record.fields;
    const itemId = f["id"] || `row-${record.rowIndex}`;

    const push = (
      code: string,
      severity: "error" | "warning",
      message: string,
      field?: string,
      value?: string,
      suggestion?: string
    ) => {
      findings.push({
        code,
        severity,
        channel: "gmc",
        rowIndex: record.rowIndex,
        itemId,
        field,
        value,
        message,
        suggestion
      });
    };

    // 1. Required fields
    for (const req of GMC_REQUIRED_FIELDS) {
      if (!f[req] || f[req].trim() === "") {
        push(
          "GMC_MISSING_REQUIRED_FIELD",
          "error",
          `Missing required Google Merchant Center attribute "${req}".`,
          req,
          undefined,
          `Populate "${req}" on every product row.`
        );
      }
    }

    // 2. Title & description limits + promo spam
    if (f["title"]) {
      if (f["title"].length > 150) {
        push(
          "GMC_TITLE_TOO_LONG",
          "error",
          `Title length ${f["title"].length} exceeds the 150-character GMC maximum.`,
          "title",
          f["title"].slice(0, 60) + "...",
          "Shorten title to <= 150 characters."
        );
      }
      if (isAllCapsSpam(f["title"])) {
        push(
          "GMC_TITLE_ALL_CAPS",
          "error",
          "Title uses excessive uppercase letters (ALL CAPS spam triggers editorial disapproval).",
          "title",
          f["title"],
          "Convert title to standard title case."
        );
      }
      if (PROMO_TITLE_RE.test(f["title"])) {
        push(
          "GMC_TITLE_PROMOTIONAL_TEXT",
          "error",
          "Title contains prohibited promotional text (e.g. FREE SHIPPING, % OFF, BUY NOW).",
          "title",
          f["title"],
          "Remove promotional claims from title; use sale_price or shipping attributes instead."
        );
      }
    }

    if (f["description"] && f["description"].length > 5000) {
      push(
        "GMC_DESCRIPTION_TOO_LONG",
        "warning",
        `Description length ${f["description"].length} exceeds 5,000 characters.`,
        "description",
        undefined,
        "Trim description to <= 5,000 characters."
      );
    }

    // 3. URL checks
    if (f["link"] && !isValidHttpUrl(f["link"])) {
      push(
        "GMC_INVALID_URL",
        "error",
        `Invalid product landing page URL "${f["link"]}".`,
        "link",
        f["link"],
        "Use an absolute http:// or https:// URL."
      );
    }
    if (f["image_link"] && !isValidHttpUrl(f["image_link"])) {
      push(
        "GMC_INVALID_IMAGE_URL",
        "error",
        `Invalid image URL "${f["image_link"]}".`,
        "image_link",
        f["image_link"],
        "Use a publicly accessible absolute image URL."
      );
    }

    // 4. Availability 2026 enum + conditional availability_date
    if (f["availability"]) {
      const avail = f["availability"].trim();
      if (!GMC_VALID_AVAILABILITY.has(avail)) {
        const mapped = AVAILABILITY_FIX_MAP[avail.toLowerCase()];
        push(
          "GMC_INVALID_AVAILABILITY",
          "error",
          `Invalid GMC availability value "${avail}". Official 2026 values: in_stock, out_of_stock, preorder, backorder.`,
          "availability",
          avail,
          mapped ? `Replace "${avail}" with "${mapped}".` : "Use one of: in_stock, out_of_stock, preorder, backorder."
        );
      } else if (avail === "preorder" || avail === "backorder") {
        const availDate = f["availability_date"]?.trim();
        if (!availDate) {
          push(
            "GMC_MISSING_AVAILABILITY_DATE",
            "error",
            `Attribute "availability_date" is required when availability is "${avail}".`,
            "availability_date",
            undefined,
            "Provide an ISO-8601 availability_date (up to 1 year in the future)."
          );
        } else {
          const parsedDate = parseGmcIsoDate(availDate);
          const oneYearMs = 366 * 24 * 60 * 60 * 1000;
          if (parsedDate === null) {
            push(
              "GMC_INVALID_AVAILABILITY_DATE",
              "error",
              `Invalid ISO-8601 availability_date "${availDate}".`,
              "availability_date",
              availDate,
              "Format as YYYY-MM-DDThh:mm+0000 or YYYY-MM-DDThh:mmZ (strict ISO-8601)."
            );
          } else if (parsedDate < ctx.now.getTime()) {
            push(
              "GMC_AVAILABILITY_DATE_IN_PAST",
              "error",
              `availability_date "${availDate}" is in the past; preorder/backorder dates must be in the future.`,
              "availability_date",
              availDate,
              "Update availability_date to a future date or change availability to in_stock/out_of_stock."
            );
          } else if (parsedDate > ctx.now.getTime() + oneYearMs) {
            push(
              "GMC_AVAILABILITY_DATE_TOO_FAR",
              "error",
              `availability_date "${availDate}" exceeds the 1-year GMC limit.`,
              "availability_date",
              availDate,
              "Set availability_date within 1 year of today."
            );
          }
        }
      }
    }

    // 5. Price & Sale Price
    let parsedPrice: ParsedPrice | null = null;
    if (f["price"]) {
      parsedPrice = parseFeedPrice(f["price"]);
      if (!parsedPrice) {
        push(
          "GMC_INVALID_PRICE_FORMAT",
          "error",
          `Invalid price "${f["price"]}". Expected "<amount> <ISO-4217>" without thousands commas (e.g. "89.99 USD").`,
          "price",
          f["price"],
          'Format as "89.99 USD".'
        );
      }
    }

    if (f["sale_price"]) {
      const parsedSale = parseFeedPrice(f["sale_price"]);
      if (!parsedSale) {
        push(
          "GMC_INVALID_SALE_PRICE_FORMAT",
          "error",
          `Invalid sale_price "${f["sale_price"]}".`,
          "sale_price",
          f["sale_price"],
          'Format as "<amount> <ISO-4217>".'
        );
      } else if (parsedPrice) {
        if (parsedSale.currency !== parsedPrice.currency) {
          push(
            "GMC_SALE_CURRENCY_MISMATCH",
            "error",
            `sale_price currency (${parsedSale.currency}) does not match price currency (${parsedPrice.currency}).`,
            "sale_price",
            f["sale_price"],
            `Use ${parsedPrice.currency} for sale_price.`
          );
        } else if (parsedSale.minorUnits >= parsedPrice.minorUnits) {
          push(
            "GMC_SALE_PRICE_NOT_LOWER",
            "error",
            `sale_price (${parsedSale.amount}) must be strictly lower than regular price (${parsedPrice.amount}).`,
            "sale_price",
            f["sale_price"],
            "Remove sale_price or set it lower than price."
          );
        }
      }
    }

    if (f["sale_price_effective_date"] && f["sale_price_effective_date"].trim() !== "") {
      const rawRange = f["sale_price_effective_date"].trim();
      if (!f["sale_price"] || f["sale_price"].trim() === "") {
        push(
          "GMC_ORPHAN_SALE_DATE",
          "warning",
          `sale_price_effective_date "${rawRange}" is set without a corresponding sale_price attribute.`,
          "sale_price_effective_date",
          rawRange,
          "Provide a valid sale_price or remove the unused sale_price_effective_date."
        );
      }
      const parts = rawRange.split("/");
      if (parts.length !== 2) {
        push(
          "GMC_INVALID_SALE_DATE_RANGE",
          "error",
          `Invalid sale_price_effective_date "${rawRange}". Expected ISO-8601 "start/end".`,
          "sale_price_effective_date",
          rawRange
        );
      } else {
        const startMs = parseGmcIsoDate(parts[0]);
        const endMs = parseGmcIsoDate(parts[1]);
        if (startMs === null || endMs === null || startMs >= endMs) {
          push(
            "GMC_INVALID_SALE_DATE_RANGE",
            "error",
            `Invalid or inverted ISO-8601 sale_price_effective_date range "${rawRange}".`,
            "sale_price_effective_date",
            rawRange,
            "Use strict ISO-8601 start/end format (e.g. 2026-12-01T00:00Z/2026-12-31T23:59Z)."
          );
        } else if (endMs < ctx.now.getTime()) {
          push(
            "GMC_EXPIRED_SALE_PRICE",
            "warning",
            `sale_price_effective_date "${rawRange}" has already expired; stale sale prices trigger page-crawl price mismatch disapprovals.`,
            "sale_price_effective_date",
            rawRange,
            "Remove expired sale_price and sale_price_effective_date."
          );
        }
      }
    }

    // 6. GTIN & identifier_exists
    const idExists = (f["identifier_exists"] ?? "").trim().toLowerCase();
    const isExempt = idExists === "no" || idExists === "false";
    if (f["gtin"]) {
      const gtinRes = validateGtin(f["gtin"]);
      if (!gtinRes.valid) {
        push(
          gtinRes.code ?? "GTIN_INVALID_FORMAT",
          "error",
          gtinRes.message ?? "Invalid GTIN.",
          "gtin",
          f["gtin"],
          gtinRes.suggestion
        );
      } else if (isExempt) {
        push(
          "GMC_IDENTIFIER_EXISTS_CONFLICT",
          "warning",
          'identifier_exists is set to "no"/"false" even though a valid GTIN is present.',
          "identifier_exists",
          f["identifier_exists"],
          'Remove identifier_exists=no when submitting valid manufacturer GTINs.'
        );
      }
    } else if (!isExempt && !(f["brand"] && f["mpn"])) {
      push(
        "GMC_MISSING_IDENTIFIER",
        "warning",
        "Missing GTIN (and missing brand+mpn fallback) without identifier_exists=no.",
        "gtin",
        undefined,
        "Submit a valid GS1 GTIN, or brand+mpn, or identifier_exists=no for custom goods."
      );
    }

    // 7. Apparel conditional attributes
    const catContext = `${f["google_product_category"] ?? ""} ${f["product_type"] ?? ""}`.trim();
    if (catContext && APPAREL_HINT_RE.test(catContext)) {
      const missingApparel = (["gender", "age_group", "color", "size"] as const).filter(
        (k) => !f[k] || f[k].trim() === ""
      );
      if (missingApparel.length > 0) {
        push(
          "GMC_MISSING_APPAREL_ATTRIBUTE",
          "warning",
          `Apparel item is missing conditional attributes: ${missingApparel.join(", ")}.`,
          missingApparel[0],
          undefined,
          `Populate ${missingApparel.join(", ")} for apparel eligibility.`
        );
      }
    }

    return findings;
  },

  validateFeed(records: readonly FeedRecord[]): AuditFinding[] {
    const findings: AuditFinding[] = [];
    const seenIds = new Map<string, number>();
    const groupVariants = new Map<string, FeedRecord[]>();

    for (const rec of records) {
      const id = rec.fields["id"]?.trim();
      if (id) {
        const prevRow = seenIds.get(id);
        if (prevRow !== undefined) {
          findings.push({
            code: "GMC_DUPLICATE_ID",
            severity: "error",
            channel: "gmc",
            rowIndex: rec.rowIndex,
            itemId: id,
            field: "id",
            value: id,
            message: `Duplicate product id "${id}" (first seen at row ${prevRow}).`,
            suggestion: "Ensure every SKU/variant has a globally unique stable id."
          });
        } else {
          seenIds.set(id, rec.rowIndex);
        }
      }

      const grp = rec.fields["item_group_id"]?.trim();
      if (grp) {
        const list = groupVariants.get(grp) ?? [];
        list.push(rec);
        groupVariants.set(grp, list);
      }
    }

    for (const [grp, list] of groupVariants.entries()) {
      if (list.length < 2) continue;
      for (const rec of list) {
        const hasDiff = Boolean(
          rec.fields["color"] || rec.fields["size"] || rec.fields["material"] || rec.fields["pattern"]
        );
        if (!hasDiff) {
          findings.push({
            code: "GMC_VARIANT_MISSING_ATTRIBUTES",
            severity: "warning",
            channel: "gmc",
            rowIndex: rec.rowIndex,
            itemId: rec.fields["id"] || `row-${rec.rowIndex}`,
            field: "item_group_id",
            value: grp,
            message: `Variant in item_group_id "${grp}" lacks differentiating attributes (color, size, material, or pattern).`,
            suggestion: "Add color, size, material, or pattern so Google can distinguish variants."
          });
        }
      }
    }

    return findings;
  }
};
