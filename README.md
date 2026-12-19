# MerchSpec

[![CI](https://github.com/twtschi/merchspec/actions/workflows/ci.yml/badge.svg)](https://github.com/twtschi/merchspec/actions/workflows/ci.yml)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Zero Runtime Dependencies](https://img.shields.io/badge/dependencies-0-2563eb)](#)
[![License: MIT](https://img.shields.io/badge/license-MIT-111827)](./LICENSE)

**Offline, zero-dependency shopping feed specification linter and GS1 GTIN validator for CI/CD pipelines and local catalog QA.**

> **Ready-to-Use Hosted API & Remote MCP Service:** Need instant GMC 2026 feed linting and GS1 GTIN validation without installing Node.js? Call our live deployed REST API & Remote MCP server at **[OpenBot Tools Pro Portal — MerchSpec](https://openbot-pro-portal.stst55.workers.dev/?service=merchspec)** (free instant Sandbox Key, 30 req/hr, no credit card).

Google Merchant Center Diagnostics tells you about broken GTINs, invalid availability enums, promotional title spam, and expired `sale_price` windows **24–72 hours after** Google ingests a broken feed and disapproves your active SKUs. MerchSpec catches those feed-spec failures locally in milliseconds—before a single broken catalog file is ever published.

---

## Architecture & Validation Pipeline

```mermaid
flowchart LR
    A["Feed Input\nRSS 2.0 / Atom XML\nTSV / CSV / JSONL / .gz"] --> B["Format Sniffer &\nBinary Parquet Guard\n(PAR1 -> Exit 2)"]
    B --> C["Streaming Parser\nNode stream + gunzip\nzero runtime deps"]
    C --> D["GS1 GTIN Engine\nMod-10 · 8/12/13/14\nExcel 8.80E+12 · Leading 0\nRestricted 02/04/20-29"]
    C --> E["GMC 2026 ChannelSpec\nRequired attrs · Enums\nPrice/Sale · Apparel\nDuplicates & Variants"]
    C --> F["Custom ChannelSpec\nExtensible JS/TS API"]
    D --> G["Audit Report & CI Gate\nHuman / --json output\nExit 0 / 1 / 2"]
    E --> G
    F --> G
```

---

## 30-Second Quickstart (Verified From Source)

MerchSpec requires **Node.js >= 20** and has **zero runtime dependencies**. Clone the repository, build once, and run against the bundled [`examples/sample-catalog.xml`](./examples/sample-catalog.xml) fixture:

```bash
git clone https://github.com/twtschi/merchspec.git
cd merchspec
npm install && npm run build

# Run against the bundled sample catalog fixture
node dist/cli.js lint examples/sample-catalog.xml --now 2026-12-07T00:00:00Z
```

To expose `merchspec` globally in your local shell after building:

```bash
npm link
merchspec lint ./your-catalog.xml --strict
```

---

## Real CLI Output

Running `node dist/cli.js lint examples/sample-catalog.xml --now 2026-12-07T00:00:00Z` produces:

```text
MerchSpec Audit (XML) | Score: 36/100 | Items: 4 | Errors: 5 | Warnings: 1
  [ERROR] GMC_INVALID_AVAILABILITY @ row 2 (SKU-PACK-204): Invalid GMC availability value "in stock". Official 2026 values: in_stock, out_of_stock, preorder, backorder.
      Fix: Replace "in stock" with "in_stock".
  [ERROR] GTIN_SCIENTIFIC_NOTATION @ row 2 (SKU-PACK-204): GTIN "8.80E+12" is formatted in scientific notation (typical Excel CSV corruption).
      Fix: Format the GTIN column as plain text in your spreadsheet and re-export the original digits.
  [ERROR] GMC_MISSING_AVAILABILITY_DATE @ row 3 (SKU-TENT-309): Attribute "availability_date" is required when availability is "preorder".
      Fix: Provide an ISO-8601 availability_date (up to 1 year in the future).
  [ERROR] GTIN_LEADING_ZERO_STRIPPED @ row 3 (SKU-TENT-309): GTIN "12345678905" has 11 digits and matches a valid GTIN-12 when zero-padded to "012345678905".
      Fix: Restore leading zero(s): "012345678905" (format column as text to prevent spreadsheet stripping).
  [ERROR] GMC_TITLE_PROMOTIONAL_TEXT @ row 4 (SKU-JKT-412): Title contains prohibited promotional text (e.g. FREE SHIPPING, % OFF, BUY NOW).
      Fix: Remove promotional claims from title; use sale_price or shipping attributes instead.
  [WARNING] GMC_EXPIRED_SALE_PRICE @ row 4 (SKU-JKT-412): sale_price_effective_date "2026-11-24T00:00Z/2026-12-01T23:59Z" has already expired; stale sale prices trigger page-crawl price mismatch disapprovals.
      Fix: Remove expired sale_price and sale_price_effective_date.
```

### Machine-Readable JSON Output (`--json`)

Pass `--json` for CI annotations, dashboards, or downstream scripts:

```bash
node dist/cli.js lint examples/sample-catalog.xml --now 2026-12-07T00:00:00Z --json
```

```json
{
  "summary": {
    "totalItems": 4,
    "validItems": 1,
    "errorItems": 3,
    "warningItems": 0,
    "totalErrors": 5,
    "totalWarnings": 1,
    "score": 36,
    "channels": ["gmc"],
    "format": "xml"
  },
  "findings": [
    {
      "code": "GMC_INVALID_AVAILABILITY",
      "severity": "error",
      "channel": "gmc",
      "rowIndex": 2,
      "itemId": "SKU-PACK-204",
      "field": "availability",
      "value": "in stock",
      "message": "Invalid GMC availability value \"in stock\". Official 2026 values: in_stock, out_of_stock, preorder, backorder.",
      "suggestion": "Replace \"in stock\" with \"in_stock\"."
    },
    {
      "code": "GTIN_SCIENTIFIC_NOTATION",
      "severity": "error",
      "channel": "gmc",
      "rowIndex": 2,
      "itemId": "SKU-PACK-204",
      "field": "gtin",
      "value": "8.80E+12",
      "message": "GTIN \"8.80E+12\" is formatted in scientific notation (typical Excel CSV corruption).",
      "suggestion": "Format the GTIN column as plain text in your spreadsheet and re-export the original digits."
    }
  ],
  "exitCode": 1
}
```

---

## Supported Formats & Validation Rules Matrix

### Input Formats

| Format | Extensions | Streaming Support | Notes |
| :--- | :--- | :--- | :--- |
| RSS 2.0 XML | `.xml`, `.rss`, `.xml.gz` | Yes | Supports `g:` namespace attributes & CDATA decoding |
| Atom 1.0 XML | `.atom`, `.xml`, `.atom.gz` | Yes | Normalizes `<entry>` elements and `g:` tags |
| Tab-Separated | `.tsv`, `.txt`, `.tsv.gz` | Yes | Standard Google Merchant Center text feed format |
| RFC-4180 CSV | `.csv`, `.csv.gz` | Yes | Handles quoted fields, embedded commas, and escaped quotes |
| JSON Lines | `.jsonl`, `.ndjson`, `.jsonl.gz` | Yes | One product JSON object per line |
| Binary Parquet | `.parquet` | Explicitly rejected | Fails fast (`exit 2`, `UNSUPPORTED_FORMAT_PARQUET`) with DuckDB conversion command |

### Built-In Rule Categories

| Category | Rule Codes | Default Severity | What It Catches |
| :--- | :--- | :--- | :--- |
| **Required Core Fields** | `GMC_MISSING_REQUIRED_FIELD` | `error` | Missing `id`, `title`, `description`, `link`, `image_link`, `availability`, or `price` |
| **GS1 GTIN Integrity** | `GTIN_SCIENTIFIC_NOTATION`, `GTIN_LEADING_ZERO_STRIPPED`, `GTIN_INVALID_CHECK_DIGIT`, `GTIN_INVALID_FORMAT`, `GTIN_RESTRICTED_PREFIX` | `error` | Excel `8.80E+12` corruption, stripped UPC-A/EAN-13 leading zeros, failed GS1 Mod-10 checksums, and disallowed in-store prefixes (`02`, `04`, `20`–`29`) |
| **GMC 2026 Availability** | `GMC_INVALID_AVAILABILITY`, `GMC_MISSING_AVAILABILITY_DATE`, `GMC_INVALID_AVAILABILITY_DATE`, `GMC_AVAILABILITY_DATE_TOO_FAR` | `error` | Legacy `"in stock"` / `"pre_order"` values, missing ISO-8601 `availability_date` on `preorder`/`backorder`, or dates > 1 year ahead |
| **Pricing & Sale Windows** | `GMC_INVALID_PRICE_FORMAT`, `GMC_INVALID_SALE_PRICE_FORMAT`, `GMC_SALE_CURRENCY_MISMATCH`, `GMC_SALE_PRICE_NOT_LOWER`, `GMC_INVALID_SALE_DATE_RANGE`, `GMC_EXPIRED_SALE_PRICE` | `error` / `warning` | Missing ISO-4217 currency, thousands commas, `sale_price >= price`, inverted date ranges, and stale expired promos |
| **Editorial & URLs** | `GMC_TITLE_TOO_LONG`, `GMC_TITLE_ALL_CAPS`, `GMC_TITLE_PROMOTIONAL_TEXT`, `GMC_DESCRIPTION_TOO_LONG`, `GMC_INVALID_URL`, `GMC_INVALID_IMAGE_URL` | `error` / `warning` | Titles > 150 chars, ALL CAPS spam, prohibited promo text (`FREE SHIPPING`, `% OFF`), malformed URLs |
| **Identifiers, Apparel & Variants** | `GMC_MISSING_IDENTIFIER`, `GMC_IDENTIFIER_EXISTS_CONFLICT`, `GMC_MISSING_APPAREL_ATTRIBUTE`, `GMC_DUPLICATE_ID`, `GMC_VARIANT_MISSING_ATTRIBUTES` | `error` / `warning` | Duplicate `id` collisions, missing GTIN/brand+MPN, apparel missing `gender`/`age_group`/`color`/`size`, and variant groups lacking differentiating attributes |

---

## MerchSpec CLI vs. Free Google Merchant Center Diagnostics

MerchSpec does not replace Merchant Center—it shifts deterministic feed QA left into CI before Google ingests your catalog.

| Capability | Free GMC Diagnostics | MerchSpec CLI (MIT) |
| :--- | :--- | :--- |
| **Detection timing** | 24–72 hours *after* feed fetch & crawl | **Milliseconds**, pre-publish in CI or terminal |
| **Runs offline in CI/CD** | No (requires upload to live GMC account) | **Yes** (zero network calls, deterministic exit codes) |
| **Excel GTIN corruption diagnostics** | Generic "Invalid GTIN" | **Pinpoints root cause**: `8.80E+12` scientific notation vs. stripped leading zero (`12345678905` -> `012345678905`) vs. restricted `02`/`20`–`29` prefix |
| **GMC 2026 enum & date checks** | Post-upload disapproval | Immediate fix hint (`"in stock"` -> `"in_stock"`, missing `preorder` date) |
| **Live landing-page crawl & policy enforcement** | **Yes** (Googlebot crawls storefront, checkout, images & merchant policies) | **No** (offline static feed validation only) |

---

## CLI Options & Exit Codes

```text
Usage:
  merchspec lint <feed-file> [options]

Options:
  --format <xml|tsv|csv|jsonl>   Override auto-detected feed format
  --json                         Emit machine-readable JSON output
  --strict                       Exit 1 on warnings as well as errors
  --now <ISO-8601>               Reference timestamp for deterministic date checks
  --help                         Show help message
```

| Exit Code | Meaning |
| :--- | :--- |
| `0` | Pass — zero validation errors (and zero warnings when `--strict` is set) |
| `1` | Validation errors detected (or warnings when `--strict` is enabled) |
| `2` | CLI usage error, missing file, or unsupported binary format (e.g. `.parquet`) |

### Minimal GitHub Actions CI Gate

```yaml
- name: Validate shopping feed before upload
  run: |
    npm ci && npm run build
    node dist/cli.js lint ./feeds/google-shopping.xml --strict
```

---

## Programmatic API & Custom `ChannelSpec`

MerchSpec exports its parser, GS1 GTIN validator, and rule engine as standard ES modules. Implement `ChannelSpec` to add custom storefront or internal catalog rules:

```ts
import {
  lintFeedText,
  gmcChannelSpec,
  type ChannelSpec,
  type AuditFinding
} from "merchspec";

const customBrandSpec: ChannelSpec = {
  id: "brand-qa",
  name: "Internal Brand QA",
  supportedFormats: ["xml", "tsv", "csv", "jsonl"],
  validateRecord(record) {
    const findings: AuditFinding[] = [];
    const margin = Number(record.fields["custom_label_0"] ?? "");
    if (record.fields["custom_label_0"] && Number.isNaN(margin)) {
      findings.push({
        code: "BRAND_INVALID_MARGIN_LABEL",
        severity: "warning",
        channel: "brand-qa",
        rowIndex: record.rowIndex,
        itemId: record.fields["id"] || `row-${record.rowIndex}`,
        field: "custom_label_0",
        value: record.fields["custom_label_0"],
        message: "custom_label_0 must be a numeric margin tier.",
        suggestion: "Set custom_label_0 to a numeric margin bucket (e.g. 10, 25, 40)."
      });
    }
    return findings;
  }
};

const report = lintFeedText(xmlString, "xml", {
  channels: [gmcChannelSpec, customBrandSpec],
  strict: true
});
console.log(report.summary, report.exitCode);
```

---

## Scope & Honest Boundaries

To keep the MIT core fast, deterministic, and dependency-free:

- **Offline static feed rules only**: MerchSpec never makes outbound HTTP requests. It does not crawl live product URLs, inspect client-side JavaScript rendering, check image resolution/watermarks, or verify Google Ads policy compliance.
- **Google Merchant Center 2026 built-in**: The open-source core ships with GS1 GTIN verification and the `gmcChannelSpec` rule set. Other marketplace schemas can be layered on via `ChannelSpec`.
- **No binary `.parquet` reader**: Reading `.parquet` directly would require heavy native/WASM dependencies. Convert Parquet exports to `.jsonl` or `.tsv` with DuckDB before linting.

---

## Development & Tests

```bash
npm test
```

Runs the full TypeScript compilation and Node built-in test suite (`tests/gtin.test.ts`, `tests/gmc.test.ts`, `tests/parsers.test.ts`, `tests/cli.test.ts`) with zero external test runner dependencies.

## License

[MIT](./LICENSE)

---

## Hosted REST API & Remote MCP Service

MerchSpec is MIT open source so you can run full streaming XML/TSV/CSV/JSONL audits locally in CI/CD at `$0`. If you want an instant zero-setup HTTPS API or Remote MCP server for catalog pipelines and AI agents (Claude Desktop, Cursor, OpenBot), use our live deployed gateway:

- **Live Service Portal & Free Sandbox Key**: [https://openbot-pro-portal.stst55.workers.dev/?service=merchspec](https://openbot-pro-portal.stst55.workers.dev/?service=merchspec)
- **Hosted REST API**: `POST https://openbot-pro-portal.stst55.workers.dev/api/merchspec/v1/lint-items` and `POST https://openbot-pro-portal.stst55.workers.dev/api/merchspec/v1/validate-gtin`
- **Remote MCP (Streamable HTTP JSON-RPC 2.0)**: `https://openbot-pro-portal.stst55.workers.dev/mcp/merchspec` (tools: `lint_gmc_items`, `validate_gs1_gtin`)

### Quick REST Example

```bash
curl -X POST "https://openbot-pro-portal.stst55.workers.dev/api/merchspec/v1/validate-gtin" \
  -H "Authorization: Bearer sk_test_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"gtin":"4006381333931"}'
```

### Remote MCP Client Config (`mcpServers`)

```json
{
  "mcpServers": {
    "merchspec": {
      "url": "https://openbot-pro-portal.stst55.workers.dev/mcp/merchspec",
      "headers": {
        "Authorization": "Bearer sk_test_YOUR_KEY"
      }
    }
  }
}
```

### Self-Host vs Hosted Service

| Capability | Self-Host CLI (MIT / GitHub) | Hosted API & Remote MCP Portal |
| :--- | :---: | :---: |
| Streaming multi-million-row XML / TSV / CSV / JSONL / `.gz` local files | ✓ | — |
| Instant HTTPS REST API (`/v1/lint-items` & `/v1/validate-gtin`) | — | ✓ |
| Zero-setup Remote MCP Server (`/mcp/merchspec`) for AI agents | — | ✓ |
| Unified API key & hourly quota management (Sandbox 30 req/hr free) | — | ✓ |
