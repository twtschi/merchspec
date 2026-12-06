import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const CLI_PATH = path.resolve(process.cwd(), "dist/cli.js");

function runCli(args: string[]): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [CLI_PATH, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? ""
    };
  }
}

describe("MerchSpec CLI E2E", () => {
  it("returns exit code 0 for valid feed, 1 for violations, and 2 for parquet/usage errors", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "merchspec-cli-"));
    try {
      const okFile = path.join(tmpDir, "ok.tsv");
      fs.writeFileSync(
        okFile,
        "id\ttitle\tdescription\tlink\timage_link\tavailability\tprice\tgtin\nSKU-1\tCeramic Mug\t12oz stoneware mug\thttps://shop.example.com/mug\thttps://shop.example.com/mug.jpg\tin_stock\t18.00 USD\t4006381333931\n"
      );
      const r0 = runCli(["lint", okFile, "--json"]);
      assert.equal(r0.status, 0);
      const parsed = JSON.parse(r0.stdout);
      assert.equal(parsed.summary.score, 100);

      const badFile = path.join(tmpDir, "bad.tsv");
      fs.writeFileSync(
        badFile,
        "id\ttitle\tdescription\tlink\timage_link\tavailability\tprice\tgtin\nSKU-2\tCeramic Mug\t12oz stoneware mug\thttps://shop.example.com/mug\thttps://shop.example.com/mug.jpg\tin stock\t18.00 USD\t4006381333939\n"
      );
      const r1 = runCli(["lint", badFile]);
      assert.equal(r1.status, 1);
      assert.match(r1.stdout, /GMC_INVALID_AVAILABILITY/);
      assert.match(r1.stdout, /GTIN_INVALID_CHECK_DIGIT/);

      const pqFile = path.join(tmpDir, "feed.parquet");
      fs.writeFileSync(pqFile, "PAR1dummy");
      const r2 = runCli(["lint", pqFile]);
      assert.equal(r2.status, 2);
      assert.match(r2.stderr, /UNSUPPORTED_FORMAT_PARQUET/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
