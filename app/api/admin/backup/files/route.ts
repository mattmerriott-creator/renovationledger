import { NextResponse } from "next/server";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { backupStamp, uploadsArchiveStream } from "@/lib/backup";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !isAdmin(user)) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }
  const { stream } = uploadsArchiveStream();
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="renovationledger-uploads-${backupStamp()}.tar.gz"`,
      "Cache-Control": "no-store",
    },
  });
}
