import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";
import { saveUpload } from "@/lib/files";

function kindOf(v: unknown): "before" | "after" {
  if (v === undefined || v === null || v === "") return "after";
  if (v === "before" || v === "after") return v;
  throw new Board.BoardError(400, "invalid_field", "'kind' must be before or after.");
}

// multipart/form-data: file (one or more), kind (before|after), caption
// or JSON: { photo_id, kind } to attach a photo already on the Photos tab.
// Files go to the app's existing upload folder; no new storage service.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; cardId: string }> }) {
  const { id, cardId } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const cid = cardIdParam(cardId);
    const type = req.headers.get("content-type") || "";
    if (type.includes("multipart/form-data")) {
      const fd = await req.formData();
      const kind = kindOf(fd.get("kind"));
      const caption = String(fd.get("caption") ?? "").slice(0, 500);
      const files = [...fd.getAll("file"), ...fd.getAll("photos")].filter((f): f is File => f instanceof File && f.size > 0);
      if (!files.length) throw new Board.BoardError(400, "invalid_file", "Send at least one image in a 'file' field.");
      const ids: number[] = [];
      for (const f of files) {
        const saved = await saveUpload(f, pid);
        if (!saved) throw new Board.BoardError(400, "invalid_file", `${f.name}: photos must be JPG, PNG, WebP, HEIC or GIF, up to 15 MB.`);
        ids.push(Board.addCardPhoto(pid, cid, { filename: saved, original_name: f.name }, kind, caption, actor));
      }
      return NextResponse.json({ photo_ids: ids }, { status: 201 });
    }
    const body = await jsonBody(req);
    if (typeof body.photo_id !== "number") {
      throw new Board.BoardError(400, "invalid_field", "Send multipart 'file', or JSON with 'photo_id'.");
    }
    Board.attachExistingPhoto(pid, cid, body.photo_id, kindOf(body.kind), actor);
    return NextResponse.json({ photo_ids: [body.photo_id] }, { status: 200 });
  });
}
