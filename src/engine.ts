import { gmcChannelSpec } from "./channels/gmc.js";
import { parseFeedText } from "./parse-core.js";
import {
  AuditFinding,
  AuditReport,
  ChannelLintContext,
  ChannelSpec,
  FeedFormat,
  FeedRecord,
  LintOptions
} from "./types.js";

export function lintRecords(
  records: readonly FeedRecord[],
  format: FeedFormat,
  options: LintOptions = {}
): AuditReport {
  const channels: readonly ChannelSpec[] = options.channels?.length ? options.channels : [gmcChannelSpec];
  const ctx: ChannelLintContext = {
    now: options.now ?? new Date(),
    format
  };

  const findings: AuditFinding[] = [];

  for (const spec of channels) {
    if (spec.supportedFormats && !spec.supportedFormats.includes(format)) {
      findings.push({
        code: "UNSUPPORTED_CHANNEL_FORMAT",
        severity: "error",
        channel: spec.id,
        rowIndex: 0,
        itemId: "_feed_",
        field: "format",
        value: format,
        message: `Channel "${spec.name}" does not accept "${format}" feeds (supported: ${spec.supportedFormats.join(", ")}).`,
        suggestion: `Export your catalog as ${spec.supportedFormats.join(" or ")} for ${spec.name}.`
      });
      continue;
    }

    for (const rec of records) {
      const recFindings = spec.validateRecord(rec, ctx);
      for (const f of recFindings) findings.push(f);
    }
    if (spec.validateFeed) {
      const feedFindings = spec.validateFeed(records, ctx);
      for (const f of feedFindings) findings.push(f);
    }
  }

  const errorRows = new Set<number>();
  const warnRows = new Set<number>();
  let totalErrors = 0;
  let totalWarnings = 0;

  for (const f of findings) {
    if (f.severity === "error") {
      totalErrors++;
      if (f.rowIndex > 0) errorRows.add(f.rowIndex);
    } else {
      totalWarnings++;
      if (f.rowIndex > 0) warnRows.add(f.rowIndex);
    }
  }

  const totalItems = records.length;
  const errorItems = errorRows.size;
  const warningItems = [...warnRows].filter((r) => !errorRows.has(r)).length;
  const validItems = Math.max(0, totalItems - errorItems);

  const hasFeedLevelError = findings.some((f) => f.severity === "error" && f.rowIndex === 0);
  let score = 100;
  if (hasFeedLevelError) {
    score = 0;
  } else if (totalItems > 0) {
    const errorPenalty = (errorItems / totalItems) * 85;
    const warnPenalty = (warningItems / totalItems) * 15;
    score = Math.max(0, Math.round(100 - errorPenalty - warnPenalty));
  }

  const exitCode: 0 | 1 | 2 =
    totalErrors > 0 || (options.strict && totalWarnings > 0) ? 1 : 0;

  return {
    summary: {
      totalItems,
      validItems,
      errorItems,
      warningItems,
      totalErrors,
      totalWarnings,
      score,
      channels: channels.map((c) => c.id),
      format
    },
    findings,
    exitCode
  };
}

export function lintFeedText(
  text: string,
  format: FeedFormat,
  options: LintOptions = {}
): AuditReport {
  const records = parseFeedText(text, format);
  return lintRecords(records, format, options);
}
