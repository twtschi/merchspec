import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lintFeedText } from "../src/engine.js";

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
});
