import * as fs from "node:fs";
import * as readline from "node:readline";
import * as zlib from "node:zlib";
import {
  assertNotParquetBytes,
  detectFormatFromFilename,
  normalizeFieldKey,
  parseCsvLine,
  parseJsonlLine,
  parseXmlItemBlock
} from "./parse-core.js";
import { FeedFormat, FeedRecord } from "./types.js";

function readMagicBytes(filePath: string): Uint8Array {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(4);
    const bytesRead = fs.readSync(fd, buf, 0, 4, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

function isGzipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export async function streamFeedFile(
  filePath: string,
  onRecord: (record: FeedRecord) => void | Promise<void>,
  explicitFormat?: FeedFormat
): Promise<{ format: FeedFormat; count: number }> {
  const magic = readMagicBytes(filePath);
  assertNotParquetBytes(magic, filePath);
  const format = explicitFormat ?? detectFormatFromFilename(filePath);
  const isGz = filePath.toLowerCase().endsWith(".gz") || isGzipMagic(magic);

  const rawStream = fs.createReadStream(filePath);
  const inputStream: NodeJS.ReadableStream = isGz ? rawStream.pipe(zlib.createGunzip()) : rawStream;

  let count = 0;

  if (format === "xml") {
    let buffer = "";
    let rowIndex = 0;
    const itemRe = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/i;
    for await (const chunk of inputStream) {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      while (true) {
        const match = itemRe.exec(buffer);
        if (!match) {
          // Keep only tail starting from last potential opening <item or <entry
          const lastItem = Math.max(buffer.lastIndexOf("<item"), buffer.lastIndexOf("<entry"));
          if (lastItem > 0) {
            buffer = buffer.slice(lastItem);
          } else if (buffer.length > 65536 && lastItem === -1) {
            buffer = buffer.slice(-1024);
          }
          break;
        }
        rowIndex++;
        count++;
        const rec = parseXmlItemBlock(match[2], rowIndex);
        await onRecord(rec);
        buffer = buffer.slice(match.index + match[0].length);
      }
    }
    return { format, count };
  }

  const rl = readline.createInterface({ input: inputStream, crlfDelay: Infinity });
  if (format === "jsonl") {
    let rowIndex = 0;
    for await (const rawLine of rl) {
      const trimmed = rawLine.replace(/^\uFEFF/, "").trim();
      if (!trimmed) continue;
      rowIndex++;
      count++;
      await onRecord(parseJsonlLine(trimmed, rowIndex));
    }
    return { format, count };
  }

  // TSV or CSV streaming (handles single-line & multi-line quoted CSV records)
  const delimiter = format === "tsv" ? "\t" : ",";
  let headers: string[] | null = null;
  let pending = "";
  let rowIndex = 0;

  const hasBalancedQuotes = (s: string): boolean => {
    let inQ = false;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"') {
        if (inQ && s[i + 1] === '"') {
          i++;
        } else {
          inQ = !inQ;
        }
      }
    }
    return !inQ;
  };

  for await (const rawLine of rl) {
    const line = pending ? `${pending}\n${rawLine}` : rawLine.replace(/^\uFEFF/, "");
    if (!line.trim()) continue;
    if (format === "csv" && !hasBalancedQuotes(line)) {
      pending = line;
      continue;
    }
    pending = "";
    const cols = parseCsvLine(line, delimiter);
    if (!headers) {
      headers = cols.map(normalizeFieldKey);
      continue;
    }
    rowIndex++;
    count++;
    const fields: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      if (!h) continue;
      fields[h] = (cols[c] ?? "").trim();
    }
    await onRecord({ rowIndex, fields });
  }

  return { format, count };
}
