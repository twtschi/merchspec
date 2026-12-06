# MerchSpec

Offline, zero-dependency shopping feed specification linter and GS1 GTIN validator for CI pipelines and local catalog QA.

## Features

- **Offline & Deterministic**: Zero runtime network calls; validates local files directly in CI or terminal.
- **Multi-Format Streaming Parser**: Supports RSS 2.0 XML (`g:` namespace), Atom 1.0 XML, TSV, RFC-4180 CSV, JSONL, and `.gz` compressed feeds.
- **GS1 GTIN-8 / 12 / 13 / 14 Verification**:
  - Mod-10 check-digit verification
  - Detects spreadsheet scientific notation corruption (`8.80E+12`)
  - Detects stripped leading zeros (`012345678905` → `12345678905`)
  - Flags GMC-restricted in-store/variable-weight GS1 prefixes (`02`, `04`, `20`–`29`)
- **Google Merchant Center 2026 Specification**:
  - Required attributes, URL validation, ISO-4217 price format, `sale_price < price`
  - Official lowercase snake_case availability enums (`in_stock`, `out_of_stock`, `preorder`, `backorder`) plus conditional `availability_date`
  - Apparel conditional attributes (`gender`, `age_group`, `color`, `size`), duplicate IDs, variant group checks, and promotional title spam detection
- **Extensible Channel Architecture**: Implement `ChannelSpec` to register additional catalog validation rule sets.

## Installation

```bash
npm install -g merchspec
```

## Usage

```bash
# Lint an XML, TSV, CSV, JSONL, or .gz feed
merchspec lint ./catalog.xml

# Emit machine-readable JSON for CI
merchspec lint ./catalog.tsv --json --strict
```

### Exit Codes

- `0`: All items passed without errors
- `1`: Validation errors found (or warnings when `--strict` is set)
- `2`: Usage or unsupported format error (e.g. binary `.parquet`)

## License

MIT
