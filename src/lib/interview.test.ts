import assert from "node:assert/strict";
import { mock, test } from "node:test";
import {
  createContextualFollowUp,
  createInterview,
  createInterviewFeedback,
  QUESTION_COUNTS,
  retrieveInterviewThemes,
  transcribeAnswer,
  validateText,
  type InterviewSession,
} from "./interview";

function mockGroq(content: Record<string, unknown>) {
  return mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [{ message: { role: "assistant", content: JSON.stringify(content) } }],
    }),
  );
}

test("question totals match the selected difficulty", () => {
  assert.deepEqual(QUESTION_COUNTS, { easy: 7, medium: 10, hard: 15 });
});

test("theme retrieval ranks role-relevant practice themes", () => {
  const results = retrieveInterviewThemes(
    "Senior backend engineer. Python, AWS, security and production incident response.",
    "Built backend services in Python and AWS; led production incident response.",
    4,
  );
  const titles = results.map((item) => item.title);
  assert.ok(titles.includes("Cloud, operations, and incident response"));
  assert.ok(titles.includes("Security and privacy"));
});

test("theme retrieval returns no unmatched themes", () => {
  assert.deepEqual(retrieveInterviewThemes("zzzxxyy qqqqq", "pppvvv"), []);
});

test("interview includes a fixed introduction and exact role question count", async () => {
  const fetchMock = mockGroq({
    questions: Array.from({ length: 6 }, (_, index) => `Describe a job-related Python challenge ${index}.`),
  });
  try {
    const result = await createInterview(
      "Built Python backend services.",
      "Backend Engineer. Python and AWS.",
      "easy",
      "test-key",
    );
    assert.equal(result.questions.length, 7);
    assert.match(result.questions[0].question.toLowerCase(), /introduce yourself/);
    assert.ok(result.questions.slice(1).every((item) => item.category === "ROLE & TECHNICAL"));
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    fetchMock.mock.restore();
  }
});

test("interview rejects incorrect question counts", async () => {
  const fetchMock = mockGroq({ questions: ["Describe one Python challenge."] });
  try {
    await assert.rejects(
      createInterview("Python engineer", "Python backend role", "easy", "test-key"),
      /expected 6/,
    );
  } finally {
    fetchMock.mock.restore();
  }
});

test("follow-up returns a validated acknowledgement and adapted question", async () => {
  const fetchMock = mockGroq({
    acknowledgement: "Thanks for describing how you handled the service issue.",
    question: "How did you decide which Python service change to make first?",
  });
  try {
    const result = await createContextualFollowUp(
      {
        level: "hard",
        job_description: "Backend Engineer. Python, AWS.",
        resume_text: "Built Python backend services.",
        retrieved_documents: [],
        questions: [],
      },
      "How did you improve the service?",
      "I investigated logs and restored the affected Python service.",
      "How did you choose the next step?",
      "test-key",
    );
    assert.match(result.acknowledgement, /Thanks/);
    assert.match(result.question, /Python/);
  } finally {
    fetchMock.mock.restore();
  }
});

test("feedback matches question indices and marks empty answers", async () => {
  const session: InterviewSession = {
    level: "easy",
    job_description: "Backend Engineer. Python.",
    resume_text: "Built Python backend services.",
    retrieved_documents: [],
    questions: [
      { category: "GETTING TO KNOW YOU", question: "Please introduce yourself." },
      { category: "ROLE & TECHNICAL", question: "Describe a Python service you improved." },
    ],
  };
  const fetchMock = mockGroq({
    overallSummary: "Your answers connect your backend experience to the role.",
    strengths: ["You explained how you handled a service issue."],
    improvements: ["Use a situation, action, and result structure."],
    questionFeedback: [0, 1].map((questionIndex) => ({
      questionIndex,
      relevance: "partial",
      clarity: "mostly_clear",
      grammarNote: "Review any speech-recognition wording that looks incorrect.",
      whatWentWell: "You addressed part of the question.",
      improveNext: "Add the actions you took and the outcome.",
      exampleAnswer: "Describe the situation, your actions, and the result.",
    })),
  });
  try {
    const result = await createInterviewFeedback(
      session,
      ["", "I investigated the service issue and restored it."],
      "test-key",
    );
    assert.equal(result.questionFeedback.length, 2);
    assert.equal(result.questionFeedback[0].relevance, "not_answered");
    assert.equal(result.questionFeedback[0].answered, false);
    assert.equal(result.questionFeedback[1].answered, true);
  } finally {
    fetchMock.mock.restore();
  }
});

test("resume and job text validation enforces limits", () => {
  assert.equal(validateText("  role context ", "Job description", 30), "role context");
  assert.throws(() => validateText(" ", "Job description", 30), /must contain/);
  assert.throws(() => validateText("too long", "Job description", 2), /must contain/);
});

test("transcription returns the editable transcript text", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () =>
    Response.json({ text: "I led a project and improved response time." }),
  );
  try {
    const text = await transcribeAnswer(
      Buffer.from("audio"),
      "answer.webm",
      "audio/webm",
      "test-key",
    );
    assert.equal(text, "I led a project and improved response time.");
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    fetchMock.mock.restore();
  }
});

test("transcription reports provider connection failures clearly", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed");
  });
  try {
    await assert.rejects(
      transcribeAnswer(Buffer.from("audio"), "answer.webm", "audio/webm", "test-key"),
      /app server could not connect to Groq.*outbound HTTPS\/DNS access/,
    );
  } finally {
    fetchMock.mock.restore();
  }
});
