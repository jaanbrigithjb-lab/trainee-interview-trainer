import {
  createInterviewFeedback,
  type InterviewSession,
} from "@/lib/interview";
import { handleApi, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async (apiKey) => {
    const body = await readJson(request);
    if (!body.session || typeof body.session !== "object" || Array.isArray(body.session)) {
      throw new Error("Interview context is invalid.");
    }
    if (!Array.isArray(body.answers) || !body.answers.every((answer) => typeof answer === "string")) {
      throw new Error("Interview answers must be a list of text responses.");
    }
    return createInterviewFeedback(
      body.session as InterviewSession,
      body.answers as string[],
      apiKey,
    );
  });
}
