// Owner-only backups, downloaded from /admin/users. No outside service: the
// database snapshot and the uploads archive are built on the server and sent
// straight to the browser, then the temp file is removed.
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import zlib from "zlib";
import { Readable } from "stream";
import getDb from "./db";

const UPLOADS_ROOT = process.env.UPLOADS_DIR || path.join(process.cwd(), "uploads");

export function backupStamp(d = new Date()): string {
  return d.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
}

// Consistent copy of the live database, including anything still in the WAL,
// taken with SQLite's online backup so the app keeps running meanwhile.
export async function snapshotDatabase(): Promise<Buffer> {
  const tmp = path.join(os.tmpdir(), `rl-backup-${crypto.randomBytes(6).toString("hex")}.db`);
  try {
    await getDb().backup(tmp);
    return fs.readFileSync(tmp);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function listFiles(root: string, rel = ""): string[] {
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(root, r));
    else if (e.isFile()) out.push(r);
  }
  return out.sort();
}

// Minimal ustar header, enough for regular files with short relative paths.
function tarHeader(name: string, size: number, mtime: Date): Buffer {
  const h = Buffer.alloc(512, 0);
  let prefix = "";
  let base = name;
  if (Buffer.byteLength(name) > 100) {
    const cut = name.lastIndexOf("/", 155);
    prefix = name.slice(0, cut);
    base = name.slice(cut + 1);
  }
  const put = (s: string, off: number, len: number) => h.write(s, off, len, "utf8");
  const oct = (n: number, len: number) => n.toString(8).padStart(len - 1, "0") + "\0";
  put(base, 0, 100);
  put(oct(0o644, 8), 100, 8);
  put(oct(0, 8), 108, 8);
  put(oct(0, 8), 116, 8);
  put(oct(size, 12), 124, 12);
  put(oct(Math.floor(mtime.getTime() / 1000), 12), 136, 12);
  put("        ", 148, 8);
  put("0", 156, 1);
  put("ustar\0", 257, 6);
  put("00", 263, 2);
  put(prefix, 345, 155);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
  return h;
}

// Streams uploads/ as a .tar.gz, one file at a time, so memory stays small.
export function uploadsArchiveStream(): { stream: ReadableStream<Uint8Array>; fileCount: number } {
  const files = listFiles(UPLOADS_ROOT);
  async function* entries() {
    for (const rel of files) {
      const full = path.join(UPLOADS_ROOT, rel);
      let st: fs.Stats;
      try {
        st = fs.statSync(full);
      } catch {
        continue; // deleted since listing
      }
      const data = fs.readFileSync(full);
      yield tarHeader(`uploads/${rel}`, data.length, st.mtime);
      yield data;
      const pad = (512 - (data.length % 512)) % 512;
      if (pad) yield Buffer.alloc(pad, 0);
    }
    yield Buffer.alloc(1024, 0);
  }
  const gz = Readable.from(entries()).pipe(zlib.createGzip());
  return { stream: Readable.toWeb(gz) as ReadableStream<Uint8Array>, fileCount: files.length };
}
