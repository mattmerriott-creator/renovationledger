import { NextRequest, NextResponse } from "next/server";
import { authenticateApiRequest } from "@/lib/api-auth";
import { crmAgentActor } from "@/lib/crm-api";
import { handleMcpMessage } from "@/lib/crm-mcp";

// MCP server for the deal CRM (Streamable HTTP, stateless, JSON responses).
// Connect an MCP client to https://<your domain>/api/mcp with the header
// `Authorization: Bearer rl_live_...` (a key from Settings → API access).
export async function POST(req: NextRequest) {
  const auth = authenticateApiRequest(req);
  if ("error" in auth) {
    const res = auth.error;
    if (res.status === 401) res.headers.set("WWW-Authenticate", 'Bearer realm="RenovationLedger"');
    return res;
  }
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } }, { status: 400 });
  }
  const actor = crmAgentActor(req);

  if (Array.isArray(payload)) {
    const out = payload.map((m) => handleMcpMessage(auth.user, actor, m)).filter((r) => r !== null);
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const res = handleMcpMessage(auth.user, actor, payload);
  return res ? NextResponse.json(res) : new NextResponse(null, { status: 202 });
}

// No server-initiated stream: this server never sends requests or
// notifications on its own, so GET (SSE) isn't offered.
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

// Stateless — there's no session to end.
export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
