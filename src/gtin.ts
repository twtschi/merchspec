export type GtinErrorCode =
  | "GTIN_SCIENTIFIC_NOTATION"
  | "GTIN_LEADING_ZERO_STRIPPED"
  | "GTIN_INVALID_FORMAT"
  | "GTIN_INVALID_CHECK_DIGIT"
  | "GTIN_RESTRICTED_PREFIX";

export interface GtinValidationResult {
  valid: boolean;
  normalized?: string;
  type?: "GTIN-8" | "GTIN-12" | "GTIN-13" | "GTIN-14";
  code?: GtinErrorCode;
  message?: string;
  suggestion?: string;
}

const VALID_LENGTHS = new Set([8, 12, 13, 14]);

export function computeGs1CheckDigit(payloadDigits: string): number {
  let sum = 0;
  for (let i = payloadDigits.length - 1, pos = 0; i >= 0; i--, pos++) {
    const digit = payloadDigits.charCodeAt(i) - 48;
    sum += digit * (pos % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheckDigit(digits: string): boolean {
  const payload = digits.slice(0, -1);
  const actual = digits.charCodeAt(digits.length - 1) - 48;
  return computeGs1CheckDigit(payload) === actual;
}

function isRestrictedPrefix(digits: string): string | null {
  if (digits.length === 8) {
    // GS1 RCN-8 restricted circulation within company (2xxxxxxx)
    if (digits.startsWith("2")) {
      return "2 (GTIN-8)";
    }
    return null;
  }
  let ean13Base: string | null = null;
  if (digits.length === 12) {
    ean13Base = "0" + digits;
  } else if (digits.length === 13) {
    ean13Base = digits;
  } else if (digits.length === 14) {
    ean13Base = digits.slice(1);
  }
  if (!ean13Base) return null;
  const prefix2 = ean13Base.slice(0, 2);
  // GMC disallowed GS1 restricted-circulation / variable-measure / coupon / refund prefixes
  if (prefix2 === "02" || prefix2 === "04" || prefix2 === "05" || prefix2 === "98" || prefix2 === "99") {
    return prefix2;
  }
  const num = Number(prefix2);
  if (num >= 20 && num <= 29) {
    return prefix2;
  }
  return null;
}

function gtinTypeForLength(len: number): "GTIN-8" | "GTIN-12" | "GTIN-13" | "GTIN-14" {
  switch (len) {
    case 8:
      return "GTIN-8";
    case 12:
      return "GTIN-12";
    case 13:
      return "GTIN-13";
    default:
      return "GTIN-14";
  }
}

export function validateGtin(rawInput: string): GtinValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      code: "GTIN_INVALID_FORMAT",
      message: "GTIN value is empty."
    };
  }

  // Catch Excel / spreadsheet scientific notation corruption (e.g. 8.80E+12, 1.23457E+11)
  if (/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(trimmed)) {
    return {
      valid: false,
      code: "GTIN_SCIENTIFIC_NOTATION",
      message: `GTIN "${trimmed}" is formatted in scientific notation (typical Excel CSV corruption).`,
      suggestion: "Format the GTIN column as plain text in your spreadsheet and re-export the original digits."
    };
  }

  const digits = trimmed.replace(/[\s-]+/g, "");
  if (!/^\d+$/.test(digits)) {
    return {
      valid: false,
      code: "GTIN_INVALID_FORMAT",
      message: `GTIN "${trimmed}" contains non-numeric characters.`,
      suggestion: "Provide an 8, 12, 13, or 14-digit numeric GS1 GTIN."
    };
  }

  // Detect Excel-stripped leading zeros (1-2 leading zeros stripped from GTIN-8 or GTIN-12)
  if (digits.length === 6 || digits.length === 7 || digits.length === 10 || digits.length === 11) {
    const targetLen = digits.length <= 7 ? 8 : 12;
    const padded = digits.padStart(targetLen, "0");
    if (hasValidCheckDigit(padded)) {
      return {
        valid: false,
        code: "GTIN_LEADING_ZERO_STRIPPED",
        message: `GTIN "${trimmed}" has ${digits.length} digits and matches a valid ${gtinTypeForLength(padded.length)} when zero-padded to "${padded}".`,
        suggestion: `Restore leading zero(s): "${padded}" (format column as text to prevent spreadsheet stripping).`
      };
    }
  }

  if (!VALID_LENGTHS.has(digits.length)) {
    return {
      valid: false,
      code: "GTIN_INVALID_FORMAT",
      message: `GTIN "${trimmed}" has invalid length ${digits.length} (expected 8, 12, 13, or 14 digits).`,
      suggestion: "Use a valid GTIN-8, UPC-A (12), EAN-13 (13), or GTIN-14 barcode."
    };
  }

  if (!hasValidCheckDigit(digits)) {
    // Also check if a 12-digit invalid GTIN-12 is actually a zero-stripped GTIN-13
    if (digits.length === 12) {
      const padded13 = "0" + digits;
      if (hasValidCheckDigit(padded13)) {
        return {
          valid: false,
          code: "GTIN_LEADING_ZERO_STRIPPED",
          message: `GTIN "${trimmed}" fails GTIN-12 checksum but matches valid GTIN-13 "${padded13}" when zero-padded.`,
          suggestion: `Restore the leading zero: "${padded13}".`
        };
      }
    }
    const expected = computeGs1CheckDigit(digits.slice(0, -1));
    return {
      valid: false,
      code: "GTIN_INVALID_CHECK_DIGIT",
      message: `GTIN "${digits}" failed GS1 check-digit validation (expected final digit ${expected}, got ${digits[digits.length - 1]}).`,
      suggestion: `Verify barcode source; expected check digit is ${expected}.`
    };
  }

  const restricted = isRestrictedPrefix(digits);
  if (restricted !== null) {
    return {
      valid: false,
      code: "GTIN_RESTRICTED_PREFIX",
      message: `GTIN "${digits}" uses restricted GS1 in-store / coupon / variable-weight prefix "${restricted}" (02, 04, 05, 20-29, 98, 99, and GTIN-8 2xxxxxxx are disallowed in shopping feeds).`,
      suggestion: "Remove restricted in-store or coupon barcodes and submit a global manufacturer GTIN or set identifier_exists=no if custom-made."
    };
  }

  return {
    valid: true,
    normalized: digits,
    type: gtinTypeForLength(digits.length)
  };
}
