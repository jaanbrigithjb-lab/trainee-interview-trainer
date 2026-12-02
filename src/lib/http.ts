import { getApiKey } from "@/lib/interview";

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Request body must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

export async function handleApi(
  request: Request,
  operation: (apiKey: string | undefined) => Promise<Response | Record<string, unknown>>,
): Promise<Response> {
  try {
    const result = await operation(getApiKey(request));
    if (result instanceof Response) return result;
    return Response.json(result, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The request could not be completed.";
    const status = /API key|configured/i.test(message)
      ? 401
      : /too long|must contain|invalid|choose easy|choose a supported|record an answer|request body/i.test(message)
        ? 400
        : 502;
    return Response.json(
      { error: message },
      { status, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }
}
