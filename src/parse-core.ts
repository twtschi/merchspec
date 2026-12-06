import { FeedFormat, FeedRecord, UnsupportedFormatError } from "./types.js";

export function detectFormatFromFilename(filename: string): FeedFormat {
  const lower = filename.toLowerCase();
  const stripped = lower.endsWith(".gz") ? lower.slice(0, -3) : lower;
  if (stripped.endsWith(".parquet")) {
    throw new UnsupportedFormatError(
      "UNSUPPORTED_FORMAT_PARQUET",
      `Binary Parquet file "${filename}" is not supported directly.`,
      "Convert to JSONL or TSV first, e.g.: duckdb -c \"COPY (SELECT * FROM 'feed.parquet') TO 'feed.jsonl' (FORMAT JSON)\""
    );
  }
  if (stripped.endsWith(".xml") || stripped.endsWith(".rss") || stripped.endsWith(".atom")) {
    return "xml";
  }
  if (stripped.endsWith(".tsv") || stripped.endsWith(".txt")) {
    return "tsv";
  }
  if (stripped.endsWith(".csv")) {
    return "csv";
  }
  if (stripped.endsWith(".jsonl") || stripped.endsWith(".ndjson")) {
    return "jsonl";
  }
  throw new UnsupportedFormatError(
    "UNSUPPORTED_FORMAT_EXTENSION",
    `Could not infer feed format from filename "${filename}".`,
    "Specify --format xml|tsv|csv|jsonl or use a standard file extension."
  );
}

export function assertNotParquetBytes(bytes: Uint8Array, sourceLabel = "input"): void {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x41 && bytes[2] === 0x52 && bytes[3] === 0x31) {
    throw new UnsupportedFormatError(
      "UNSUPPORTED_FORMAT_PARQUET",
      `Binary Parquet header (PAR1) detected in "${sourceLabel}".`,
      "Convert Parquet to JSONL or TSV before linting (e.g. via DuckDB or pandas)."
    );
  }
}

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, "&")
    .trim();
}

export function normalizeFieldKey(rawKey: string): string {
  const cleaned = rawKey.trim().toLowerCase();
  const strippedNs = cleaned.includes(":") ? cleaned.slice(cleaned.indexOf(":") + 1) : cleaned;
  return strippedNs.replace(/[\s-]+/g, "_");
}

export function parseXmlItemBlock(block: string, rowIndex: number): FeedRecord {
  const fields: Record<string, string> = {};
  // Handle self-closing Atom <link href="..."/>
  const atomLinkRe = /<(?:[a-zA-Z0-9_-]+:)?link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = atomLinkRe.exec(block)) !== null) {
    if (!fields["link"]) {
      fields["link"] = decodeXmlEntities(m[1]);
    }
  }

  // Handle standard <g:tag>value</g:tag> or <tag>value</tag> (skip nested sub-tags like <g:shipping> by keeping leaf values)
  const tagRe = /<([a-zA-Z0-9_:-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g;
  while ((m = tagRe.exec(block)) !== null) {
    const key = normalizeFieldKey(m[1]);
    const rawVal = m[2];
    const hasChildElement = /<[a-zA-Z]/.test(rawVal) && !rawVal.includes("<![CDATA[");
    if (hasChildElement) {
      // Extract nested shipping/tax subfields if needed, while still recording raw summary
      fields[key] = rawVal.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    } else {
      const val = decodeXmlEntities(rawVal);
      if (fields[key] === undefined || fields[key] === "") {
        fields[key] = val;
      }
    }
  }
  return { rowIndex, fields };
}

export function parseXmlFeed(text: string): FeedRecord[] {
  const records: FeedRecord[] = [];
  const itemRe = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = itemRe.exec(text)) !== null) {
    idx++;
    records.push(parseXmlItemBlock(match[2], idx));
  }
  return records;
}

export function parseCsvLine(line: string, delimiter: string): string[] {
  const cols: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"' && cur.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        cols.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
  }
  cols.push(cur);
  return cols;
}

export function splitCsvRecords(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < clean.length && clean[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"' && cur.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cur);
        cur = "";
      } else if (ch === "\r") {
        if (i + 1 < clean.length && clean[i + 1] === "\n") i++;
        row.push(cur);
        if (row.some((cell) => cell.trim() !== "")) rows.push(row);
        row = [];
        cur = "";
      } else if (ch === "\n") {
        row.push(cur);
        if (row.some((cell) => cell.trim() !== "")) rows.push(row);
        row = [];
        cur = "";
      } else {
        cur += ch;
      }
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  }
  return rows;
}

export function parseDelimitedFeed(text: string, delimiter: "," | "\t"): FeedRecord[] {
  const rows = splitCsvRecords(text, delimiter);
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizeFieldKey);
  const records: FeedRecord[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const fields: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      if (!h) continue;
      fields[h] = (cols[c] ?? "").trim();
    }
    records.push({ rowIndex: r, fields });
  }
  return records;
}

export function jsonValueToFieldString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val.trim();
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return JSON.stringify(val);
}

export function parseJsonlLine(line: string, rowIndex: number): FeedRecord {
  const parsed = JSON.parse(line) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Row ${rowIndex} in JSONL must be a JSON object.`);
  }
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    fields[normalizeFieldKey(k)] = jsonValueToFieldString(v);
  }
  return { rowIndex, fields };
}

export function parseJsonlFeed(text: string): FeedRecord[] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = clean.split(/\r?\n/);
  const records: FeedRecord[] = [];
  let rowIndex = 0;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    rowIndex++;
    records.push(parseJsonlLine(trimmed, rowIndex));
  }
  return records;
}

export function parseFeedText(text: string, format: FeedFormat): FeedRecord[] {
  switch (format) {
    case "xml":
      return parseXmlFeed(text);
    case "tsv":
      return parseDelimitedFeed(text, "\t");
    case "csv":
      return parseDelimitedFeed(text, ",");
    case "jsonl":
      return parseJsonlFeed(text);
  }
}
