import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeGs1CheckDigit, validateGtin } from "../src/gtin.js";

describe("GS1 GTIN Golden Vectors", () => {
  it("validates official GTIN-8, GTIN-12, GTIN-13, and GTIN-14 codes", () => {
    // GTIN-8: 9638507 -> check digit 4
    assert.equal(computeGs1CheckDigit("9638507"), 4);
    assert.deepEqual(validateGtin("96385074"), {
      valid: true,
      normalized: "96385074",
      type: "GTIN-8"
    });

    // GTIN-12 (UPC-A): 03600029145 -> check digit 2
    assert.equal(computeGs1CheckDigit("03600029145"), 2);
    assert.deepEqual(validateGtin("036000291452"), {
      valid: true,
      normalized: "036000291452",
      type: "GTIN-12"
    });

    // GTIN-13 (EAN-13): 400638133393 -> check digit 1
    assert.equal(computeGs1CheckDigit("400638133393"), 1);
    assert.deepEqual(validateGtin("4006381333931"), {
      valid: true,
      normalized: "4006381333931",
      type: "GTIN-13"
    });

    // GTIN-14: 1001234567890 -> check digit 2
    assert.equal(computeGs1CheckDigit("1001234567890"), 2);
    assert.deepEqual(validateGtin("10012345678902"), {
      valid: true,
      normalized: "10012345678902",
      type: "GTIN-14"
    });

    // Handles formatted hyphenated/spaced GTINs
    const spaced = validateGtin("4006-3813-3393-1");
    assert.equal(spaced.valid, true);
    assert.equal(spaced.normalized, "4006381333931");
  });

  it("rejects invalid GS1 check digits with expected digit hint", () => {
    const res = validateGtin("4006381333939");
    assert.equal(res.valid, false);
    assert.equal(res.code, "GTIN_INVALID_CHECK_DIGIT");
    assert.match(res.message ?? "", /expected final digit 1/);
  });

  it("detects Excel scientific notation corruption", () => {
    for (const bad of ["8.80E+12", "1.23457E+11", "4.00638e+12"]) {
      const res = validateGtin(bad);
      assert.equal(res.valid, false);
      assert.equal(res.code, "GTIN_SCIENTIFIC_NOTATION");
    }
  });

  it("detects Excel-stripped leading zeros on GTIN-8, GTIN-12, and GTIN-13", () => {
    // 036000291452 stripped to 11 digits: 36000291452
    const upc = validateGtin("36000291452");
    assert.equal(upc.valid, false);
    assert.equal(upc.code, "GTIN_LEADING_ZERO_STRIPPED");
    assert.match(upc.suggestion ?? "", /036000291452/);

    // 01234565 (GTIN-8) stripped to 7 digits: 1234565
    assert.equal(computeGs1CheckDigit("0123456"), 5);
    const ean8 = validateGtin("1234565");
    assert.equal(ean8.valid, false);
    assert.equal(ean8.code, "GTIN_LEADING_ZERO_STRIPPED");

    // 001234567895 (GTIN-12 with two leading zeros) stripped to 10 digits: 1234567895
    const c12 = computeGs1CheckDigit("00123456789");
    const full12 = `00123456789${c12}`;
    const stripped10 = full12.slice(2);
    const upcDoubleZero = validateGtin(stripped10);
    assert.equal(upcDoubleZero.valid, false);
    assert.equal(upcDoubleZero.code, "GTIN_LEADING_ZERO_STRIPPED");
    assert.match(upcDoubleZero.suggestion ?? "", new RegExp(full12));
  });

  it("rejects GMC restricted in-store / coupon / variable-weight GS1 prefixes (02, 04, 05, 20-29, 98, 99, GTIN-8 2xxxxxxx)", () => {
    const mk = (prefix: string, payloadLen: number) => {
      const base = (prefix + "1234567890123").slice(0, payloadLen);
      return base + String(computeGs1CheckDigit(base));
    };
    const restrictedSamples = [
      mk("02", 12), // EAN-13 02
      mk("04", 12), // EAN-13 04
      mk("05", 12), // EAN-13 05 (coupons)
      mk("20", 12), // EAN-13 20
      mk("25", 12), // EAN-13 25
      mk("29", 12), // EAN-13 29
      mk("98", 12), // EAN-13 98 (refund receipts / coupons)
      mk("99", 12), // EAN-13 99 (coupons)
      mk("2", 11),  // UPC-A 2 -> 02
      mk("4", 11),  // UPC-A 4 -> 04
      mk("5", 11),  // UPC-A 5 -> 05
      mk("120", 13), // GTIN-14 indicator 1 + prefix 20
      mk("199", 13), // GTIN-14 indicator 1 + prefix 99
      mk("20", 7),   // GTIN-8 2xxxxxxx (RCN-8 restricted)
      "0501234567890",
      "9901234567899",
      "9801234567892",
      "501234567890",
      "20123451"
    ];
    for (const code of restrictedSamples) {
      const res = validateGtin(code);
      assert.equal(res.valid, false, `Expected restricted failure for ${code}`);
      assert.equal(res.code, "GTIN_RESTRICTED_PREFIX", `Expected GTIN_RESTRICTED_PREFIX for ${code}, got ${res.code}`);
    }
    // ISBN-13 (978/979) must remain valid
    const isbn = mk("978", 12);
    assert.equal(validateGtin(isbn).valid, true, `ISBN-13 ${isbn} should remain valid`);
  });
});
