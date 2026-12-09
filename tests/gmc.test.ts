import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lintFeedText } from "../src/engine.js";
import { parseFeedPrice, parseGmcIsoDate } from "../src/channels/gmc.js";

const NOW = new Date("2026-12-06T12:00:00Z");

describe("Google Merchant Center 2026 Golden Spec Vectors", () => {
  it("passes a clean GMC XML feed including valid preorder with availability_date", () => {
    const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <item>
      <g:id>SHOE-BLK-10</g:id>
      <g:item_group_id>SHOE-01</g:item_group_id>
      <g:title>AeroStride Running Shoe - Black, Size 10</g:title>
      <g:description>Breathable knit running shoe engineered for daily road miles.</g:description>
      <g:link>https://brand.example.com/products/aerostride?variant=101</g:link>
      <g:image_link>https://cdn.example.com/aerostride-blk.jpg</g:image_link>
      <g:availability>in_stock</g:availability>
      <g:price>129.99 USD</g:price>
      <g:sale_price>99.99 USD</g:sale_price>
      <g:sale_price_effective_date>2026-12-01T00:00Z/2026-12-31T23:59Z</g:sale_price_effective_date>
      <g:brand>AeroStride</g:brand>
      <g:gtin>4006381333931</g:gtin>
      <g:google_product_category>Apparel &amp; Accessories &gt; Shoes</g:google_product_category>
      <g:gender>unisex</g:gender>
      <g:age_group>adult</g:age_group>
      <g:color>Black</g:color>
      <g:size>10</g:size>
    </item>
    <item>
      <g:id>SHOE-WHT-10</g:id>
      <g:item_group_id>SHOE-01</g:item_group_id>
      <g:title>AeroStride Running Shoe - White, Size 10</g:title>
      <g:description>Limited launch edition breathable running shoe.</g:description>
      <g:link>https://brand.example.com/products/aerostride?variant=102</g:link>
      <g:image_link>https://cdn.example.com/aerostride-wht.jpg</g:image_link>
      <g:availability>preorder</g:availability>
      <g:availability_date>2027-01-15T00:00Z</g:availability_date>
      <g:price>129.99 USD</g:price>
      <g:brand>AeroStride</g:brand>
      <g:gtin>036000291452</g:gtin>
      <g:google_product_category>Apparel &amp; Accessories &gt; Shoes</g:google_product_category>
      <g:gender>unisex</g:gender>
      <g:age_group>adult</g:age_group>
      <g:color>White</g:color>
      <g:size>10</g:size>
    </item>
  </channel>
</rss>`;
    const report = lintFeedText(xml, "xml", { now: NOW });
    assert.equal(report.summary.totalErrors, 0);
    assert.equal(report.summary.totalWarnings, 0);
    assert.equal(report.summary.score, 100);
    assert.equal(report.exitCode, 0);
  });

  it("rejects space-separated 'in stock' and OpenAI 'pre_order' on GMC, and requires availability_date for preorder/backorder", () => {
    const tsv = [
      "id\ttitle\tdescription\tlink\timage_link\tavailability\tprice\tidentifier_exists",
      "A1\tDesk Lamp\tWarm LED lamp\thttps://a.example.com/1\thttps://a.example.com/1.jpg\tin stock\t49.00 USD\tno",
      "A2\tDesk Lamp v2\tWarm LED lamp\thttps://a.example.com/2\thttps://a.example.com/2.jpg\tpre_order\t59.00 USD\tno",
      "A3\tDesk Lamp v3\tWarm LED lamp\thttps://a.example.com/3\thttps://a.example.com/3.jpg\tbackorder\t59.00 USD\tno"
    ].join("\n");

    const report = lintFeedText(tsv, "tsv", { now: NOW });
    const codes = report.findings.map((f) => `${f.itemId}:${f.code}`);
    assert.ok(codes.includes("A1:GMC_INVALID_AVAILABILITY"));
    assert.ok(codes.includes("A2:GMC_INVALID_AVAILABILITY"));
    assert.ok(codes.includes("A3:GMC_MISSING_AVAILABILITY_DATE"));
    assert.equal(report.exitCode, 1);
  });

  it("catches sale_price >= price, expired sale date, promo spam, ALL CAPS, apparel missing attrs, and duplicate IDs", () => {
    const tsv = [
      "id\ttitle\tdescription\tlink\timage_link\tavailability\tprice\tsale_price\tsale_price_effective_date\tgtin\tgoogle_product_category",
      "DUP-1\tWINTER JACKET FREE SHIPPING 50% OFF\tWarm coat\thttps://a.example.com/1\thttps://a.example.com/1.jpg\tin_stock\t100.00 USD\t110.00 USD\t2026-10-01T00:00Z/2026-10-15T23:59Z\t8.80E+12\tApparel > Jackets",
      "DUP-1\tNormal Jacket\tWarm coat\thttps://a.example.com/2\thttps://a.example.com/2.jpg\tin_stock\t100.00 USD\t\t\t4006381333931\tHome"
    ].join("\n");

    const report = lintFeedText(tsv, "tsv", { now: NOW });
    const codes = new Set(report.findings.map((f) => f.code));
    assert.ok(codes.has("GMC_TITLE_ALL_CAPS"));
    assert.ok(codes.has("GMC_TITLE_PROMOTIONAL_TEXT"));
    assert.ok(codes.has("GMC_SALE_PRICE_NOT_LOWER"));
    assert.ok(codes.has("GMC_EXPIRED_SALE_PRICE"));
    assert.ok(codes.has("GTIN_SCIENTIFIC_NOTATION"));
    assert.ok(codes.has("GMC_MISSING_APPAREL_ATTRIBUTE"));
    assert.ok(codes.has("GMC_DUPLICATE_ID"));
  });

  it("enforces ISO-4217 currency validity, 0/2/3 decimal rules, and exact integer minor units", () => {
    // 3-decimal currencies (KWD, BHD, JOD, OMR)
    const kwd = parseFeedPrice("12.500 KWD");
    assert.deepEqual(kwd, { amount: 12.5, minorUnits: 12500, decimals: 3, currency: "KWD" });
    assert.equal(parseFeedPrice("12.50 KWD")?.minorUnits, 12500);
    assert.equal(parseFeedPrice("12.5000 KWD"), null);

    // 0-decimal currencies (JPY, KRW, VND)
    const jpy = parseFeedPrice("1500 JPY");
    assert.deepEqual(jpy, { amount: 1500, minorUnits: 1500, decimals: 0, currency: "JPY" });
    assert.equal(parseFeedPrice("1500.50 JPY"), null);
    assert.equal(parseFeedPrice("1500.00 JPY"), null);

    // 2-decimal currencies & invalid currency codes
    const usd = parseFeedPrice("10.02 USD");
    assert.deepEqual(usd, { amount: 10.02, minorUnits: 1002, decimals: 2, currency: "USD" });
    assert.equal(parseFeedPrice("19.999 USD"), null);
    assert.equal(parseFeedPrice("19.99 ZZZ"), null);
    assert.equal(parseFeedPrice("0.00 USD"), null);
  });

  it("strictly parses ISO-8601 dates as UTC when timezone omitted, rejects non-ISO dates, flags past availability_date and orphan sale dates", () => {
    // Timezone-less ISO-8601 defaults strictly to UTC (no local TZ drift!)
    const noTzMs = parseGmcIsoDate("2026-12-07T04:00");
    assert.equal(noTzMs, Date.UTC(2026, 11, 7, 4, 0, 0));
    // Non-ISO human date strings must be rejected
    assert.equal(parseGmcIsoDate("Dec 1, 2026"), null);
    assert.equal(parseGmcIsoDate("2026-02-30T00:00Z"), null);
    // Explicit numeric offset without colon (+0000 / -0800) supported
    assert.equal(parseGmcIsoDate("2026-12-07T04:00+0800"), Date.UTC(2026, 11, 6, 20, 0, 0));

    const refNow = new Date("2026-12-07T00:00:00Z");
    const tsv = [
      "id\ttitle\tdescription\tlink\timage_link\tavailability\tavailability_date\tprice\tsale_price\tsale_price_effective_date\tidentifier_exists",
      // Valid UTC-default sale window (4h remaining at 2026-12-07T00:00:00Z)
      "SKU-UTC-OK\tValid UTC Promo\tDesc\thttps://a.example.com/1\thttps://a.example.com/1.jpg\tin_stock\t\t50.00 USD\t39.99 USD\t2026-12-01T00:00/2026-12-07T04:00\tno",
      // Non-ISO human date range must fail
      "SKU-NON-ISO\tHuman Date\tDesc\thttps://a.example.com/2\thttps://a.example.com/2.jpg\tin_stock\t\t50.00 USD\t39.99 USD\tDec 1, 2026/Dec 31, 2026\tno",
      // Past availability_date on preorder must fail
      "SKU-PAST-AVAIL\tPast Preorder\tDesc\thttps://a.example.com/3\thttps://a.example.com/3.jpg\tpreorder\t2025-01-01T00:00Z\t50.00 USD\t\t\tno",
      // Orphan sale_price_effective_date without sale_price must warn
      "SKU-ORPHAN\tOrphan Sale Date\tDesc\thttps://a.example.com/4\thttps://a.example.com/4.jpg\tin_stock\t\t50.00 USD\t\t2026-12-01T00:00Z/2026-12-31T23:59Z\tno"
    ].join("\n");

    const report = lintFeedText(tsv, "tsv", { now: refNow });
    const byItem = (id: string) => report.findings.filter((f) => f.itemId === id).map((f) => f.code);
    assert.deepEqual(byItem("SKU-UTC-OK"), []);
    assert.ok(byItem("SKU-NON-ISO").includes("GMC_INVALID_SALE_DATE_RANGE"));
    assert.ok(byItem("SKU-PAST-AVAIL").includes("GMC_AVAILABILITY_DATE_IN_PAST"));
    assert.ok(byItem("SKU-ORPHAN").includes("GMC_ORPHAN_SALE_DATE"));
  });
});
