import { createInterview, validateText } from "@/lib/interview";
import { handleApi, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async (apiKey) => {
    const body = await readJson(request);
    const resumeText = validateText(body.resumeText, "Resume", 60_000);
    const jobDescription = validateText(body.jobDescription, "Job description", 20_000);
    const level = body.level;
    if (level !== "easy" && level !== "medium" && level !== "hard") {
      throw new Error("Choose easy, medium, or hard interview difficulty.");
    }
    return createInterview(resumeText, jobDescription, level, apiKey);
  });
}
