export type Severity = "error" | "warning";

export type FeedFormat = "xml" | "tsv" | "csv" | "jsonl";

export interface FeedRecord {
  rowIndex: number;
  fields: Record<string, string>;
}

export interface AuditFinding {
  code: string;
  severity: Severity;
  channel: string;
  rowIndex: number;
  itemId: string;
  field?: string;
  value?: string;
  message: string;
  suggestion?: string;
}

export interface ChannelLintContext {
  now: Date;
  format?: FeedFormat;
}

export interface ChannelSpec {
  readonly id: string;
  readonly name: string;
  readonly supportedFormats?: readonly FeedFormat[];
  validateRecord(record: FeedRecord, ctx: ChannelLintContext): AuditFinding[];
  validateFeed?(records: readonly FeedRecord[], ctx: ChannelLintContext): AuditFinding[];
}

export interface AuditSummary {
  totalItems: number;
  validItems: number;
  errorItems: number;
  warningItems: number;
  totalErrors: number;
  totalWarnings: number;
  score: number;
  channels: string[];
  format: FeedFormat;
}

export interface AuditReport {
  summary: AuditSummary;
  findings: AuditFinding[];
  exitCode: 0 | 1 | 2;
}

export interface LintOptions {
  format?: FeedFormat;
  channels?: readonly ChannelSpec[];
  now?: Date;
  strict?: boolean;
}

export class UnsupportedFormatError extends Error {
  readonly code: string;
  readonly suggestion: string;

  constructor(code: string, message: string, suggestion: string) {
    super(message);
    this.name = "UnsupportedFormatError";
    this.code = code;
    this.suggestion = suggestion;
  }
}
