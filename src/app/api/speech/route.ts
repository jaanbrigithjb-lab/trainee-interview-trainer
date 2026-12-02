import { speakQuestion, validateText } from "@/lib/interview";
import { handleApi, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async (apiKey) => {
    const body = await readJson(request);
    const text = validateText(body.text, "Question", 500);
    const voice = body.voice === "troy" ? "troy" : "autumn";
    const audio = await speakQuestion(text, voice, apiKey);
    return new Response(new Uint8Array(audio), {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  });
}
