import { NextResponse } from "next/server";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { backupStamp, snapshotDatabase } from "@/lib/backup";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !isAdmin(user)) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }
  const data = await snapshotDatabase();
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Disposition": `attachment; filename="renovationledger-${backupStamp()}.db"`,
      "Content-Length": String(data.length),
      "Cache-Control": "no-store",
    },
  });
}
