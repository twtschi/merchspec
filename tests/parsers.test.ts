import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { parseFeedText, detectFormatFromFilename } from "../src/parse-core.js";
import { streamFeedFile } from "../src/stream-node.js";
import { FeedRecord, UnsupportedFormatError } from "../src/types.js";

describe("Multi-Format Feed Parsers", () => {
  it("parses RSS 2.0 XML with g: namespace and CDATA", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <item>
      <g:id>SKU-001</g:id>
      <g:title><![CDATA[Trail Running Shoe & Sock Bundle]]></g:title>
      <g:description>Lightweight cushioned trail shoe</g:description>
      <g:link>https://shop.example.com/p/sku-001?variant=123</g:link>
      <g:image_link>https://cdn.example.com/sku-001.jpg</g:image_link>
      <g:availability>in_stock</g:availability>
      <g:price>119.00 USD</g:price>
    </item>
  </channel>
</rss>`;
    const rows = parseFeedText(xml, "xml");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].fields["id"], "SKU-001");
    assert.equal(rows[0].fields["title"], "Trail Running Shoe & Sock Bundle");
    assert.equal(rows[0].fields["price"], "119.00 USD");
  });

  it("parses Atom 1.0 XML entries including self-closing link href", () => {
    const atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:g="http://base.google.com/ns/1.0">
  <entry>
    <g:id>ATOM-1</g:id>
    <title>Merino Beanie</title>
    <link href="https://shop.example.com/beanie" />
    <g:price>35.00 USD</g:price>
  </entry>
</feed>`;
    const rows = parseFeedText(atom, "xml");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].fields["id"], "ATOM-1");
    assert.equal(rows[0].fields["link"], "https://shop.example.com/beanie");
  });

  it("parses RFC-4180 CSV with quoted commas and escaped quotes", () => {
    const csv = `id,title,description,price
"SKU-1","Wool Sweater, ""Heathered"" Gray","Soft, warm\nmerino knit",89.99 USD`;
    const rows = parseFeedText(csv, "csv");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].fields["title"], 'Wool Sweater, "Heathered" Gray');
    assert.equal(rows[0].fields["description"], "Soft, warm\nmerino knit");
  });

  it("parses TSV and JSONL feeds", () => {
    const tsv = "id\ttitle\tprice\nT-1\tCanvas Tote\t24.00 USD";
    assert.equal(parseFeedText(tsv, "tsv")[0].fields["id"], "T-1");

    const jsonl = '{"item_id":"J-1","title":"Espresso Mug","price":"18.50 USD","target_countries":["US","CA"]}\n';
    const jRows = parseFeedText(jsonl, "jsonl");
    assert.equal(jRows.length, 1);
    assert.equal(jRows[0].fields["item_id"], "J-1");
    assert.equal(jRows[0].fields["target_countries"], '["US","CA"]');
  });

  it("streams .jsonl.gz and rejects .parquet by extension and PAR1 magic bytes", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "merchspec-parse-"));
    try {
      const gzPath = path.join(tmpDir, "catalog.jsonl.gz");
      const payload = '{"id":"GZ-1","title":"Flask","price":"29.00 USD"}\n{"id":"GZ-2","title":"Cap","price":"19.00 USD"}\n';
      fs.writeFileSync(gzPath, zlib.gzipSync(Buffer.from(payload, "utf8")));

      const out: FeedRecord[] = [];
      const res = await streamFeedFile(gzPath, (r) => { out.push(r); });
      assert.equal(res.format, "jsonl");
      assert.equal(out.length, 2);
      assert.equal(out[1].fields["id"], "GZ-2");

      assert.throws(() => detectFormatFromFilename("catalog.parquet"), (err: unknown) => {
        return err instanceof UnsupportedFormatError && err.code === "UNSUPPORTED_FORMAT_PARQUET";
      });

      const pqPath = path.join(tmpDir, "sneaky.tsv");
      fs.writeFileSync(pqPath, Buffer.from("PAR1fake-parquet-body"));
      await assert.rejects(
        () => streamFeedFile(pqPath, () => {}),
        (err: unknown) => err instanceof UnsupportedFormatError && err.code === "UNSUPPORTED_FORMAT_PARQUET"
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
