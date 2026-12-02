import {
  createContextualFollowUp,
  type InterviewSession,
  validateText,
} from "@/lib/interview";
import { handleApi, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async (apiKey) => {
    const body = await readJson(request);
    const session = body.session;
    if (!session || typeof session !== "object" || Array.isArray(session)) {
      throw new Error("Interview context is invalid.");
    }
    const context = session as InterviewSession;
    const answeredQuestion = validateText(body.answeredQuestion, "Question", 500);
    const answer = validateText(body.answer, "Answer", 6_000);
    const plannedQuestion = validateText(body.plannedQuestion, "Next question", 500);
    return createContextualFollowUp(
      context,
      answeredQuestion,
      answer,
      plannedQuestion,
      apiKey,
    );
  });
}
