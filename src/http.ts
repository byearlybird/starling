export function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/** Returns null for malformed JSON, which callers reject like any other wrong shape. */
export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}
