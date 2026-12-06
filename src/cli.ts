#!/usr/bin/env node
import * as fs from "node:fs";
import { lintRecords } from "./engine.js";
import { streamFeedFile } from "./stream-node.js";
import { FeedFormat, FeedRecord, UnsupportedFormatError } from "./types.js";

function printUsage(): void {
  console.log(`MerchSpec - Offline shopping feed linter & GS1 GTIN validator

Usage:
  merchspec lint <feed-file> [options]

Options:
  --format <xml|tsv|csv|jsonl>   Override auto-detected feed format
  --json                         Emit machine-readable JSON output
  --strict                       Exit 1 on warnings as well as errors
  --now <ISO-8601>               Reference timestamp for date checks
  --help                         Show this help message

Exit codes:
  0  Pass (no errors)
  1  Validation errors found (or warnings under --strict)
  2  CLI usage or unsupported file format error`);
}

function parseArgs(argv: string[]): {
  command?: string;
  file?: string;
  format?: FeedFormat;
  json: boolean;
  strict: boolean;
  now?: Date;
  help: boolean;
} {
  const out: {
    command?: string;
    file?: string;
    format?: FeedFormat;
    json: boolean;
    strict: boolean;
    now?: Date;
    help: boolean;
  } = { json: false, strict: false, help: false };

  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      out.help = true;
    } else if (a === "--json") {
      out.json = true;
    } else if (a === "--strict") {
      out.strict = true;
    } else if (a === "--format" && argv[i + 1]) {
      const fmt = argv[++i].toLowerCase();
      if (fmt === "xml" || fmt === "tsv" || fmt === "csv" || fmt === "jsonl") {
        out.format = fmt;
      } else {
        throw new Error(`Invalid --format "${fmt}". Expected xml, tsv, csv, or jsonl.`);
      }
    } else if (a === "--now" && argv[i + 1]) {
      const d = new Date(argv[++i]);
      if (Number.isNaN(d.getTime())) throw new Error("Invalid --now ISO-8601 timestamp.");
      out.now = d;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown flag "${a}".`);
    } else {
      positional.push(a);
    }
  }

  out.command = positional[0];
  out.file = positional[1];
  return out;
}

async function main(): Promise<void> {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help || !args.command) {
      printUsage();
      process.exit(args.help ? 0 : 2);
    }
    if (args.command !== "lint" || !args.file) {
      console.error("Error: expected `merchspec lint <feed-file>`.");
      process.exit(2);
    }
    if (!fs.existsSync(args.file)) {
      console.error(`Error: file not found: ${args.file}`);
      process.exit(2);
    }

    const records: FeedRecord[] = [];
    const { format } = await streamFeedFile(
      args.file,
      (rec) => {
        records.push(rec);
      },
      args.format
    );

    const report = lintRecords(records, format, {
      strict: args.strict,
      now: args.now
    });

    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      const s = report.summary;
      console.log(
        `MerchSpec Audit (${s.format.toUpperCase()}) | Score: ${s.score}/100 | Items: ${s.totalItems} | Errors: ${s.totalErrors} | Warnings: ${s.totalWarnings}`
      );
      if (report.findings.length === 0) {
        console.log("PASS: No specification issues detected.");
      } else {
        for (const f of report.findings.slice(0, 50)) {
          const loc = f.rowIndex > 0 ? `row ${f.rowIndex} (${f.itemId})` : "feed";
          console.log(`  [${f.severity.toUpperCase()}] ${f.code} @ ${loc}: ${f.message}`);
          if (f.suggestion) {
            console.log(`      Fix: ${f.suggestion}`);
          }
        }
        if (report.findings.length > 50) {
          console.log(`  ... and ${report.findings.length - 50} more findings (use --json for full list).`);
        }
      }
    }

    process.exit(report.exitCode);
  } catch (err) {
    if (err instanceof UnsupportedFormatError) {
      console.error(`[${err.code}] ${err.message}`);
      console.error(`Fix: ${err.suggestion}`);
      process.exit(2);
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${msg}`);
    process.exit(2);
  }
}

main();
