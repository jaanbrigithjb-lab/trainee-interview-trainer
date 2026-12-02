import { transcribeAnswer } from "@/lib/interview";
import { handleApi } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_AUDIO_SIZE = 4 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async (apiKey) => {
    const formData = await request.formData();
    const audio = formData.get("audio");
    if (!(audio instanceof File) || audio.size === 0) {
      throw new Error("Record an answer before requesting transcription.");
    }
    if (audio.size > MAX_AUDIO_SIZE) {
      throw new Error("Audio recording is larger than 4 MB. Record a shorter answer and retry.");
    }
    const prompt = formData.get("prompt");
    if (prompt !== null && (typeof prompt !== "string" || prompt.length > 1_000)) {
      throw new Error("Transcription context must be 1,000 characters or fewer.");
    }
    const text = await transcribeAnswer(
      Buffer.from(await audio.arrayBuffer()),
      audio.name || "answer.webm",
      audio.type || "audio/webm",
      apiKey,
      typeof prompt === "string" ? prompt : undefined,
    );
    return { text };
  });
}
