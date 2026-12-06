// Every test file gets its own throwaway SQLite database and uploads folder,
// set before lib/db is first imported. Nothing touches buildledger.db.
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rl-test-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");
process.env.UPLOADS_DIR = path.join(dir, "uploads");
