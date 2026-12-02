import { MODEL } from "@/lib/interview";
import { handleApi } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async (apiKey) => {
    if (!apiKey) {
      return {
        ok: false,
        detail: "No Groq API key is configured. Add one in Settings or configure GROQ_API_KEY.",
        checks: [],
      };
    }

    const measurements: number[] = [];
    const failures: string[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const started = performance.now();
      try {
        const response = await fetch("https://api.groq.com/openai/v1/models", {
          headers: { Authorization: `Bearer ${apiKey}` },
          cache: "no-store",
          signal: AbortSignal.timeout(7_000),
        });
        measurements.push(Math.round(performance.now() - started));
        if (response.status === 401) {
          failures.push(`check ${attempt + 1}: Groq rejected the API key.`);
        } else if (response.status === 429) {
          failures.push(`check ${attempt + 1}: Groq is rate-limiting requests; wait and retry.`);
        } else if (!response.ok) {
          failures.push(`check ${attempt + 1}: Groq responded with HTTP ${response.status}.`);
        } else {
          const result: unknown = await response.json();
          const models =
            result && typeof result === "object" && "data" in result
              ? (result.data as Array<{ id?: unknown }>)
              : [];
          if (!Array.isArray(models) || !models.some((item) => item?.id === MODEL)) {
            failures.push(`check ${attempt + 1}: configured model “${MODEL}” is not available.`);
          }
        }
      } catch (error) {
        failures.push(
          `check ${attempt + 1}: could not reach Groq (${error instanceof Error ? error.name : "NetworkError"}).`,
        );
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 200));
    }

    if (failures.length) {
      return {
        ok: false,
        detail: `Groq checks succeeded ${3 - failures.length}/3 times. ${failures.join(" ")}`,
        checks: measurements,
      };
    }
    const fastest = Math.min(...measurements);
    const slowest = Math.max(...measurements);
    const average = Math.round(measurements.reduce((sum, item) => sum + item, 0) / measurements.length);
    const stable = slowest <= 4_000 && slowest - fastest <= 3_000;
    return {
      ok: stable,
      detail: `Groq and model “${MODEL}” answered 3/3 times (average ${average} ms; range ${fastest}–${slowest} ms). ${stable ? "Connection appears stable." : "Connection is slow or variable; check your network."}`,
      checks: measurements,
    };
  });
}
