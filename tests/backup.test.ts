import { describe, it, expect } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import Database from "better-sqlite3";
import getDb from "@/lib/db";
import { snapshotDatabase, uploadsArchiveStream } from "@/lib/backup";

describe("backups", () => {
  it("database snapshot opens and has the same rows", async () => {
    getDb().prepare("INSERT INTO users (email, name, password_hash, plan) VALUES ('b@example.test', 'B', 'x:y', 'pro')").run();
    const buf = await snapshotDatabase();
    const f = path.join(os.tmpdir(), `snap-${Date.now()}.db`);
    fs.writeFileSync(f, buf);
    const copy = new Database(f, { readonly: true });
    expect(copy.pragma("integrity_check", { simple: true })).toBe("ok");
    expect((copy.prepare("SELECT COUNT(*) n FROM users WHERE email = 'b@example.test'").get() as { n: number }).n).toBe(1);
    copy.close();
    fs.rmSync(f);
  });

  it("uploads archive extracts with tar and matches the files", async () => {
    const root = process.env.UPLOADS_DIR!;
    fs.mkdirSync(path.join(root, "7"), { recursive: true });
    const big = Buffer.alloc(70_000, 7);
    fs.writeFileSync(path.join(root, "7", "a.jpg"), big);
    fs.writeFileSync(path.join(root, "7", "b.pdf"), "receipt");
    const { stream, fileCount } = uploadsArchiveStream();
    expect(fileCount).toBe(2);
    const bytes = Buffer.from(await new Response(stream).arrayBuffer());
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "untar-"));
    fs.writeFileSync(path.join(out, "u.tgz"), bytes);
    execFileSync("tar", ["xzf", "u.tgz"], { cwd: out });
    expect(fs.readFileSync(path.join(out, "uploads/7/a.jpg")).equals(big)).toBe(true);
    expect(fs.readFileSync(path.join(out, "uploads/7/b.pdf"), "utf8")).toBe("receipt");
  });
});
