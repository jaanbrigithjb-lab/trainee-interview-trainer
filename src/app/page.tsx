"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import type {
  Difficulty,
  InterviewFeedback,
  InterviewQuestion,
  InterviewSession,
} from "@/lib/interview";

type AppPage = "setup" | "readiness" | "interview" | "results";
type Readiness = { ok: boolean; detail: string; checks: number[] };
type ApiKeyStatus = "loading" | "saved" | "server" | "empty" | "error";
type FeedbackErrorState = { error: string; session: InterviewSession };
type NavIconName = "setup" | "devices" | "interview" | "feedback" | "settings" | "close" | "menu";

const pageOrder: AppPage[] = ["setup", "readiness", "interview", "results"];

function NavIcon({ name }: { name: NavIconName }) {
  const paths: Record<NavIconName, ReactNode> = {
    setup: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" /></>,
    devices: <><rect x="3" y="4" width="13" height="15" rx="2" /><path d="M7 16h5M8 21h3m8-12h2v11h-7" /></>,
    interview: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8" /></>,
    feedback: <><path d="M4 19V5m0 14h17" /><path d="m7 15 4-4 3 2 6-7" /><path d="M16 6h4v4" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9L16 20h-8l-.2-1.2a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1A8 8 0 0 1 4.5 13L3 12l1.5-2 .1-.5-.1-.5L3 7l1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9L8 3h8l.2 1.4a8 8 0 0 1 1.6.9l1.7-.7L21 7l-1.4 1.1a8 8 0 0 1 0 2.8L21 12l-1.5 2-.1.5Z" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
  };

  return (
    <svg aria-hidden="true" className="nav-icon" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      {paths[name]}
    </svg>
  );
}

const STORAGE_KEY = "face-to-face.groq-api-key";
const MAX_RESUME_SIZE = 10 * 1024 * 1024;
const MAX_RESUME_LENGTH = 60_000;
const MAX_JOB_LENGTH = 20_000;
const MAX_ANSWER_LENGTH = 6_000;
const MAX_AUDIO_SIZE = 4 * 1024 * 1024;
const MAX_FULLSCREEN_EXITS = 3;
const FULLSCREEN_RETURN_DELAY_SECONDS = 5;
const RECORDING_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/ogg;codecs=opus",
  "audio/webm",
  "audio/mp4",
];
const QUESTION_HINTS = [
  "Try to include a specific example",
  "Take a moment to think it through",
];
const EMPTY_FEEDBACK_ERROR = "Personalized AI feedback was unavailable.";

async function apiRequest<T>(
  path: string,
  body: unknown,
  apiKey: string,
): Promise<T> {
  const headers = new Headers();
  let requestBody: BodyInit;
  if (body instanceof FormData) {
    requestBody = body;
  } else {
    headers.set("Content-Type", "application/json");
    requestBody = JSON.stringify(body);
  }
  if (apiKey) headers.set("x-groq-api-key", apiKey);
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers,
      body: requestBody,
      cache: "no-store",
    });
  } catch {
    throw new Error("Could not reach the interview service. Check your connection and retry.");
  }
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      result && typeof result === "object" && "error" in result && typeof result.error === "string"
        ? result.error
        : `The request failed with status ${response.status}.`;
    throw new Error(message);
  }
  return result as T;
}

async function transcribeWithUserKey(
  recording: Blob,
  filename: string,
  apiKey: string,
  prompt: string,
): Promise<string> {
  const formData = new FormData();
  formData.append("file", recording, filename);
  formData.append("model", "whisper-large-v3");
  formData.append("response_format", "json");
  if (prompt) formData.append("prompt", prompt.slice(0, 1_000));

  let response: Response;
  try {
    response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData,
      cache: "no-store",
    });
  } catch {
    throw new Error(
      "Could not connect to Groq directly from this browser. Check internet access to api.groq.com and retry; your recording is preserved.",
    );
  }

  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error("Groq rejected your personal API key. Update it in Settings and retry.");
    }
    if (response.status === 429) {
      throw new Error("Groq is rate-limiting transcription requests. Wait a moment and retry.");
    }
    const detail =
      result && typeof result === "object" && "error" in result
        ? result.error
        : undefined;
    throw new Error(
      `Groq transcription failed (HTTP ${response.status})${typeof detail === "string" ? `: ${detail}` : "."}`,
    );
  }
  if (!result || typeof result !== "object" || !("text" in result) || typeof result.text !== "string") {
    throw new Error("Groq returned no transcript. You can retry or type your answer.");
  }
  return result.text;
}

async function parseResume(file: File): Promise<string> {
  if (!file) throw new Error("Choose a resume file to continue.");
  if (file.size > MAX_RESUME_SIZE) throw new Error(`${file.name} is larger than the 10 MB limit.`);
  const suffix = file.name.split(".").pop()?.toLowerCase();
  let text = "";
  if (suffix === "pdf") {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.6.5.438.min.mjs";
    const document = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages: string[] = [];
    for (let index = 1; index <= document.numPages; index += 1) {
      const page = await document.getPage(index);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
          .join(" "),
      );
    }
    text = pages.join("\n");
  } else if (suffix === "docx") {
    const mammoth = await import("mammoth/mammoth.browser");
    const extracted = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    text = extracted.value;
  } else if (suffix === "rtf") {
    const { stripRtf } = await import("rtf-to-text");
    text = stripRtf(new TextDecoder("windows-1252").decode(await file.arrayBuffer()));
  } else if (suffix === "txt" || suffix === "md") {
    text = new TextDecoder("utf-8").decode(await file.arrayBuffer());
  } else {
    throw new Error(`“${file.name}” is not supported. Choose PDF, DOCX, TXT, MD or RTF.`);
  }
  if (!text.trim()) {
    throw new Error("No readable text was found in the resume. Try a text-based PDF or DOCX.");
  }
  if (text.length > MAX_RESUME_LENGTH) {
    throw new Error("The extracted resume is too long to analyze. Use a shorter resume file.");
  }
  return text.trim();
}

function fallbackFeedback(
  session: InterviewSession,
  answers: string[],
  duration: string,
): InterviewFeedback {
  const answered = answers.filter((answer) => answer.trim());
  const wordCounts = answered.map((answer) => answer.split(/\s+/).filter(Boolean).length);
  const average = wordCounts.length
    ? Math.round(wordCounts.reduce((sum, count) => sum + count, 0) / wordCounts.length)
    : 0;
  const detailed = wordCounts.filter((count) => count >= 35).length;
  const strengths: string[] = [];
  const improvements: string[] = [];
  if (answered.length === session.questions.length) {
    strengths.push("You completed every question — that follow-through is a great interview habit.");
  } else {
    strengths.push(
      `You practiced ${answered.length} of ${session.questions.length} questions. Every bit of rehearsal helps.`,
    );
  }
  if (detailed) {
    strengths.push(
      `${detailed} ${detailed === 1 ? "answer includes" : "answers include"} room for context and detail. Specific examples make your experience memorable.`,
    );
  } else {
    improvements.push(
      "Try adding a specific example to each answer. A situation, your action, and the result help bring your experience to life.",
    );
  }
  if (average && average < 25) {
    improvements.push(
      "A little more detail can help your strengths come through. Aim for a brief example, the action you took, and what happened.",
    );
  } else if (average >= 25) {
    strengths.push(
      "You gave yourself space to explain your thinking. Keep connecting your actions to the impact they made.",
    );
  }
  if (answers.some((answer) => /\b(result|improv|increased|reduced|saved|delivered|achieved|learned|impact)\w*\b/i.test(answer))) {
    strengths.push("You mentioned outcomes and impact — that helps an interviewer understand the value of your work.");
  } else {
    improvements.push(
      "Where you can, finish examples with the outcome: what improved, what you learned, or what you would do differently.",
    );
  }
  improvements.push(
    "Before your next interview, pick one accomplishment and practice telling it in a clear beginning, middle, and end.",
  );
  return {
    overallSummary: `You finished the interview and answered ${answered.length} of ${session.questions.length} questions in ${duration}. AI analysis was unavailable, so the notes below are general practice guidance.`,
    strengths: strengths.slice(0, 4),
    improvements: improvements.slice(0, 3),
    questionFeedback: session.questions.map((question, questionIndex) => ({
      question: question.question,
      answer: answers[questionIndex],
      questionIndex,
      relevance: "not_assessed",
      clarity: "not_assessed",
      grammarNote: "AI feedback was unavailable, so transcript wording was not assessed.",
      whatWentWell: "This question is an opportunity to share a relevant example from your experience.",
      improveNext: "Connect your specific actions to an outcome and explain what you learned.",
      exampleAnswer:
        "Describe the situation, explain your specific actions, and close with the result, using only experience from your resume.",
      answered: Boolean(answers[questionIndex]?.trim()),
    })),
  };
}

function InterviewerAvatar({ voice }: { voice: "autumn" | "troy" }) {
  const name = voice === "troy" ? "Alex Chen" : "Avery Chen";
  return (
    <div className="interviewer-card">
      <div className="card-topline">YOUR INTERVIEWER</div>
      <div className="avatar-stage">
        <div className="avatar-orbit" />
        <div className="avatar">
          <div className="avatar-hair" />
          <div className="avatar-head"><span /><span /><i /></div>
          <div className="avatar-neck" />
          <div className="avatar-shirt" />
        </div>
        <div className="avatar-name-tag">
          <span className="online-indicator" />
          <span><b>{name}</b><small>AI interview partner</small></span>
        </div>
      </div>
      <div className="interviewer-meta">
        <span>✳ &nbsp; Warm &amp; thoughtful</span>
        <span>◖ &nbsp; Voice interview</span>
      </div>
    </div>
  );
}

export default function Home() {
  const [page, setPage] = useState<AppPage>("setup");
  const [apiKey, setApiKey] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiKeyVisible, setApiKeyVisible] = useState(false);
  const [apiKeyStatus, setApiKeyStatus] = useState<ApiKeyStatus>("loading");
  const [apiKeyMessage, setApiKeyMessage] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [fullscreenActive, setFullscreenActive] = useState(false);
  const [fullscreenNotice, setFullscreenNotice] = useState("");
  const [fullscreenExitCount, setFullscreenExitCount] = useState(0);
  const [fullscreenCountdown, setFullscreenCountdown] = useState<number | null>(null);
  const [tabReturnNotice, setTabReturnNotice] = useState(false);
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [consent, setConsent] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [readinessError, setReadinessError] = useState("");
  const [working, setWorking] = useState("");
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [micReady, setMicReady] = useState(false);
  const [micError, setMicError] = useState("");
  const [testRecordingUrl, setTestRecordingUrl] = useState("");
  const [isTestRecording, setIsTestRecording] = useState(false);
  const [session, setSession] = useState<InterviewSession | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [answerError, setAnswerError] = useState("");
  const [followUpError, setFollowUpError] = useState("");
  const [acknowledgement, setAcknowledgement] = useState("");
  const [voice, setVoice] = useState<"autumn" | "troy">("autumn");
  const [soundOn, setSoundOn] = useState(true);
  const [questionAudioUrl, setQuestionAudioUrl] = useState("");
  const [interviewRecording, setInterviewRecording] = useState<Blob | null>(null);
  const [interviewRecordingUrl, setInterviewRecordingUrl] = useState("");
  const [isInterviewRecording, setIsInterviewRecording] = useState(false);
  const [transcriptionError, setTranscriptionError] = useState("");
  const [feedback, setFeedback] = useState<InterviewFeedback | null>(null);
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackRetry, setFeedbackRetry] = useState<FeedbackErrorState | null>(null);
  const [duration, setDuration] = useState("0m 0s");
  const [resultsAnswers, setResultsAnswers] = useState<string[]>([]);
  const [resultsQuestions, setResultsQuestions] = useState<InterviewQuestion[]>([]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const testStreamRef = useRef<MediaStream | null>(null);
  const testRecorderRef = useRef<MediaRecorder | null>(null);
  const interviewStreamRef = useRef<MediaStream | null>(null);
  const interviewRecorderRef = useRef<MediaRecorder | null>(null);
  const testChunksRef = useRef<BlobPart[]>([]);
  const interviewChunksRef = useRef<BlobPart[]>([]);
  const objectUrlsRef = useRef<string[]>([]);
  const fullscreenExitCountRef = useRef(0);

  function createObjectUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    objectUrlsRef.current.push(url);
    return url;
  }

  function revokeObjectUrl(url: string) {
    URL.revokeObjectURL(url);
    objectUrlsRef.current = objectUrlsRef.current.filter((item) => item !== url);
  }

  function clearQuestionAudio() {
    if (questionAudioUrl) revokeObjectUrl(questionAudioUrl);
    setQuestionAudioUrl("");
  }

  function clearInterviewRecording() {
    if (interviewRecordingUrl) revokeObjectUrl(interviewRecordingUrl);
    setInterviewRecordingUrl("");
    setInterviewRecording(null);
    setTranscriptionError("");
  }

  useEffect(() => {
    try {
      const savedKey = window.localStorage.getItem(STORAGE_KEY)?.trim() || "";
      if (savedKey && savedKey.length <= 512) {
        setApiKey(savedKey);
        setApiKeyInput(savedKey);
        setApiKeyStatus("saved");
        setApiKeyMessage("Loaded your saved API key from this browser.");
      } else {
        if (savedKey) {
          window.localStorage.removeItem(STORAGE_KEY);
          setApiKeyMessage("The saved browser API key was invalid and has been removed.");
        }
        setApiKeyStatus(savedKey ? "error" : "server");
      }
    } catch (error) {
      setApiKeyStatus("error");
      setApiKeyMessage(
        `Browser storage is unavailable (${error instanceof Error ? error.name : "UnknownError"}). Your key cannot be saved.`,
      );
    }
  }, []);

  useEffect(() => {
    if (!startedAt || page !== "interview") return;
    const updateElapsed = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt, page]);

  useEffect(() => {
    const updateFullscreen = () => {
      const active = Boolean(document.fullscreenElement);
      setFullscreenActive(active);
      if (active) {
        setFullscreenCountdown(null);
        setFullscreenNotice("");
        return;
      }
      if (page !== "interview" || fullscreenCountdown !== null) return;

      const exitCount = fullscreenExitCountRef.current + 1;
      fullscreenExitCountRef.current = exitCount;
      setFullscreenExitCount(exitCount);
      setFullscreenCountdown(FULLSCREEN_RETURN_DELAY_SECONDS);
      setFullscreenNotice(
        exitCount >= MAX_FULLSCREEN_EXITS
          ? `Fullscreen exit limit reached (${MAX_FULLSCREEN_EXITS}/${MAX_FULLSCREEN_EXITS}). Returning to the homepage in ${FULLSCREEN_RETURN_DELAY_SECONDS} seconds.`
          : `You exited fullscreen. ${MAX_FULLSCREEN_EXITS - exitCount} ${MAX_FULLSCREEN_EXITS - exitCount === 1 ? "attempt" : "attempts"} remaining.`,
      );
    };
    document.addEventListener("fullscreenchange", updateFullscreen);
    setFullscreenActive(Boolean(document.fullscreenElement));
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, [page, fullscreenCountdown]);

  useEffect(() => {
    if (fullscreenCountdown === null || page !== "interview") return;
    if (fullscreenCountdown === 0) {
      setFullscreenCountdown(null);
      if (fullscreenExitCount >= MAX_FULLSCREEN_EXITS) {
        resetInterview();
      } else {
        requestInterviewFullscreen();
      }
      return;
    }
    const timer = window.setTimeout(
      () => setFullscreenCountdown((remaining) => remaining === null ? null : remaining - 1),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [fullscreenCountdown, fullscreenExitCount, page]);

  useEffect(() => {
    if (page !== "interview" || fullscreenActive || fullscreenCountdown !== null) return;
    const resumeFullscreen = () => {
      if (!document.fullscreenElement) requestInterviewFullscreen();
    };
    document.addEventListener("pointerdown", resumeFullscreen, { once: true, capture: true });
    document.addEventListener("keydown", resumeFullscreen, { once: true, capture: true });
    return () => {
      document.removeEventListener("pointerdown", resumeFullscreen, true);
      document.removeEventListener("keydown", resumeFullscreen, true);
    };
  }, [fullscreenActive, fullscreenCountdown, page]);

  useEffect(() => {
    if (page !== "interview") return;
    let leftInterviewTab = false;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        leftInterviewTab = true;
      } else if (leftInterviewTab) {
        setTabReturnNotice(true);
        leftInterviewTab = false;
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [page]);

  useEffect(() => {
    if (page === "interview" || !document.fullscreenElement) return;
    void document.exitFullscreen().catch(() => {
      setFullscreenNotice("Use your browser’s fullscreen control to leave fullscreen.");
    });
  }, [page]);

  useEffect(() => {
    return () => {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      testStreamRef.current?.getTracks().forEach((track) => track.stop());
      interviewStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    return () => objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const questionCount = session?.questions.length || 0;
  const question = session?.questions[current];
  const answer = answers[current] || "";
  const answeredCount = useMemo(
    () => resultsAnswers.filter((item) => item.trim()).length,
    [resultsAnswers],
  );
  const averageWords = useMemo(() => {
    const values = resultsAnswers.filter((item) => item.trim());
    if (!values.length) return 0;
    return Math.round(
      values.reduce((sum, item) => sum + item.trim().split(/\s+/).length, 0) / values.length,
    );
  }, [resultsAnswers]);

  const runReadinessCheck = useCallback(async (key = apiKey) => {
    setReadinessError("");
    setReadiness(null);
    setWorking("Checking your connection and Groq access…");
    try {
      const result = await apiRequest<Readiness>("/api/readiness", {}, key);
      setReadiness(result);
    } catch (error) {
      setReadinessError(error instanceof Error ? error.message : "The connection check failed.");
    } finally {
      setWorking("");
    }
  }, [apiKey]);

  async function handleSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSetupError("");
    if (!consent) {
      setSetupError("Agree to the Groq data-processing notice before starting the AI interview.");
      return;
    }
    if (!resumeFile || !jobDescription.trim()) {
      setSetupError("Choose a resume file and enter the job description to continue.");
      return;
    }
    if (jobDescription.length > MAX_JOB_LENGTH) {
      setSetupError("The job description is too long to analyze. Please shorten it to 20,000 characters or fewer.");
      return;
    }
    setWorking("Reading your resume…");
    try {
      const extracted = await parseResume(resumeFile);
      setResumeText(extracted);
      setPage("readiness");
      setSidebarOpen(false);
      await runReadinessCheck();
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : "Could not prepare the interview.");
    } finally {
      setWorking("");
    }
  }

  function handleResumeChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    setResumeFile(file);
    setSetupError("");
  }

  function requestInterviewFullscreen() {
    if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) {
      setFullscreenNotice("Fullscreen is unavailable in this browser. The interview can continue in this window.");
      return;
    }
    try {
      void document.documentElement.requestFullscreen().then(
        () => setFullscreenNotice(""),
        () => setFullscreenNotice("Your browser blocked automatic fullscreen. Click anywhere in the interview to return to fullscreen."),
      );
    } catch {
      setFullscreenNotice("Your browser blocked automatic fullscreen. Click anywhere in the interview to return to fullscreen.");
    }
  }

  function saveApiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = apiKeyInput.trim();
    if (!value) {
      setApiKeyMessage("Enter a key, or choose Use server default.");
      setApiKeyStatus("error");
      return;
    }
    if (value.length > 512) {
      setApiKeyMessage("API keys must be 512 characters or fewer.");
      setApiKeyStatus("error");
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
      setApiKey(value);
      setApiKeyInput(value);
      setApiKeyMessage("Your API key override is saved in this browser.");
      setApiKeyStatus("saved");
      if (page === "readiness") void runReadinessCheck(value);
    } catch (error) {
      setApiKeyStatus("error");
      setApiKeyMessage(
        `Could not save your API key (${error instanceof Error ? error.name : "UnknownError"}). Your key is not stored.`,
      );
    }
  }

  function useServerDefault() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      setApiKey("");
      setApiKeyInput("");
      setApiKeyMessage("Using the server’s default API key.");
      setApiKeyStatus("server");
      if (page === "readiness") void runReadinessCheck("");
    } catch (error) {
      setApiKeyStatus("error");
      setApiKeyMessage(
        `Could not clear browser storage (${error instanceof Error ? error.name : "UnknownError"}).`,
      );
    }
  }

  async function startCameraPreview() {
    setCameraError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraReady(true);
    } catch (error) {
      setCameraReady(false);
      setCameraError(
        `Could not access the camera (${error instanceof Error ? error.name : "PermissionError"}). Check browser permissions and try again.`,
      );
    }
  }

  function stopCameraPreview() {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraReady(false);
  }

  async function startMicrophoneTest() {
    setMicError("");
    if (testRecordingUrl) revokeObjectUrl(testRecordingUrl);
    setTestRecordingUrl("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      testStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      testRecorderRef.current = recorder;
      testChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) testChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const recording = new Blob(testChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setTestRecordingUrl(createObjectUrl(recording));
        testStreamRef.current?.getTracks().forEach((track) => track.stop());
        testStreamRef.current = null;
        setIsTestRecording(false);
      };
      recorder.start();
      setMicReady(true);
      setIsTestRecording(true);
      window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 1800);
    } catch (error) {
      setMicReady(false);
      setMicError(
        `Could not access the microphone (${error instanceof Error ? error.name : "PermissionError"}). Check browser permissions and try again.`,
      );
    }
  }

  function startInterview() {
    if (!readiness?.ok || !micReady || !cameraReady) return;
    fullscreenExitCountRef.current = 0;
    setSidebarOpen(false);
    setFullscreenExitCount(0);
    setFullscreenCountdown(null);
    setFullscreenNotice("");
    requestInterviewFullscreen();
    void createInterview();
  }

  async function createInterview() {
    if (!readiness?.ok || !micReady || !cameraReady) return;
    stopCameraPreview();
    setReadinessError("");
    setWorking("Creating your personalized interview questions…");
    try {
      const created = await apiRequest<InterviewSession>(
        "/api/interview",
        { resumeText, jobDescription: jobDescription.trim(), level: difficulty },
        apiKey,
      );
      setSession(created);
      setAnswers(Array(created.questions.length).fill(""));
      setCurrent(0);
      setStartedAt(Date.now());
      setElapsedSeconds(0);
      setAnswerError("");
      setFollowUpError("");
      setAcknowledgement("");
      clearQuestionAudio();
      clearInterviewRecording();
      setFeedback(null);
      setFeedbackError("");
      setFeedbackRetry(null);
      setTabReturnNotice(false);
      setPage("interview");
    } catch (error) {
      setReadinessError(error instanceof Error ? error.message : "Could not create the interview.");
    } finally {
      setWorking("");
    }
  }

  async function startInterviewRecording() {
    setAnswerError("");
    setTranscriptionError("");
    clearInterviewRecording();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      interviewStreamRef.current = stream;
      const mimeType = RECORDING_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      interviewRecorderRef.current = recorder;
      interviewChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) interviewChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const recordingType = recorder.mimeType || "audio/webm";
        const recording = new Blob(interviewChunksRef.current, { type: recordingType });
        if (recording.size > MAX_AUDIO_SIZE) {
          setAnswerError("The audio recording is larger than 4 MB. Record a shorter answer.");
        } else if (!recording.size) {
          setAnswerError("No audio was captured. Check your microphone and record your answer again.");
        } else {
          setInterviewRecording(recording);
          setInterviewRecordingUrl(createObjectUrl(recording));
        }
        interviewStreamRef.current?.getTracks().forEach((track) => track.stop());
        interviewStreamRef.current = null;
        setIsInterviewRecording(false);
      };
      recorder.start();
      setIsInterviewRecording(true);
    } catch (error) {
      setAnswerError(
        `Could not access the microphone (${error instanceof Error ? error.name : "PermissionError"}). You can type your answer instead.`,
      );
    }
  }

  function stopInterviewRecording() {
    if (interviewRecorderRef.current?.state === "recording") interviewRecorderRef.current.stop();
  }

  async function transcribeInterviewRecording() {
    if (!interviewRecording) return;
    setWorking("Transcribing your answer…");
    setAnswerError("");
    setTranscriptionError("");
    try {
      const formData = new FormData();
      const mimeType = interviewRecording.type.split(";")[0].toLowerCase();
      const extensionByMimeType: Record<string, string> = {
        "audio/webm": "webm",
        "audio/mp4": "m4a",
        "audio/ogg": "ogg",
        "audio/wav": "wav",
        "audio/mpeg": "mp3",
      };
      const extension = extensionByMimeType[mimeType];
      if (!extension) {
        throw new Error(`This browser recorded an unsupported audio format (${mimeType || "unknown"}). Try recording again in a supported browser.`);
      }
      const filename = `answer.${extension}`;
      const prompt = question
        ? `Interview answer to: ${question.question}. Preserve the speaker's words, names, and technical terms.`
        : "";
      let result: { text: string };
      if (apiKey) {
        result = {
          text: await transcribeWithUserKey(interviewRecording, filename, apiKey, prompt),
        };
      } else {
        formData.append("audio", interviewRecording, filename);
        if (prompt) formData.append("prompt", prompt);
        result = await apiRequest<{ text: string }>("/api/transcribe", formData, apiKey);
      }
      if (typeof result.text !== "string" || !result.text.trim()) {
        throw new Error("The transcription service returned no words. You can retry or type your answer.");
      }
      updateAnswer(result.text.trim());
      clearInterviewRecording();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Transcription failed.";
      if (/^the app server could not connect to groq/i.test(message)) {
        setTranscriptionError(
          `${message} This is a hosting-network issue, not an API-key issue. Your recording is preserved. To bypass Vercel for transcription, add your own Groq API key in Settings; personal keys send audio directly from this browser to Groq.`,
        );
      } else if (/could not reach the interview service|failed to connect|fetch failed|network error/i.test(message)) {
        setTranscriptionError(`Could not reach this app's server. Check your internet connection and retry. ${message}`);
      } else {
        setTranscriptionError(`${message} Your recording is still available; retry transcription or type your answer.`);
      }
    } finally {
      setWorking("");
    }
  }

  function updateAnswer(value: string) {
    if (value.length > MAX_ANSWER_LENGTH) {
      setAnswerError("Answers must be 6,000 characters or fewer.");
      return;
    }
    setAnswers((previous) => previous.map((item, index) => (index === current ? value : item)));
    setAnswerError("");
  }

  async function playQuestion() {
    if (!question || !soundOn) return;
    setAnswerError("");
    setWorking("Preparing voice playback…");
    try {
      const headers = new Headers({ "Content-Type": "application/json" });
      if (apiKey) headers.set("x-groq-api-key", apiKey);
      const response = await fetch("/api/speech", {
        method: "POST",
        headers,
        body: JSON.stringify({ text: question.question, voice }),
        cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || `Voice playback failed with status ${response.status}.`);
      }
      const audioUrl = createObjectUrl(await response.blob());
      setQuestionAudioUrl((previous) => {
        if (previous) revokeObjectUrl(previous);
        return audioUrl;
      });
    } catch (error) {
      setAnswerError(`Voice playback is unavailable: ${error instanceof Error ? error.message : "service error"}. You can read the question below.`);
    } finally {
      setWorking("");
    }
  }

  function elapsedLabel(seconds: number) {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return `${minutes}m ${remainder}s`;
  }

  async function finishInterview(activeSession: InterviewSession, allAnswers: string[]) {
    const elapsed = startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : elapsedSeconds;
    const finalDuration = elapsedLabel(elapsed);
    setDuration(finalDuration);
    setResultsAnswers(allAnswers);
    setResultsQuestions(activeSession.questions);
    setWorking("Generating AI feedback…");
    try {
      const result = await apiRequest<InterviewFeedback>(
        "/api/feedback",
        { session: activeSession, answers: allAnswers },
        apiKey,
      );
      setFeedback(result);
      setFeedbackError("");
      setFeedbackRetry(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The feedback request failed.";
      setFeedback(fallbackFeedback(activeSession, allAnswers, finalDuration));
      setFeedbackError(message);
      setFeedbackRetry({ error: message, session: activeSession });
    } finally {
      setWorking("");
      setPage("results");
    }
  }

  async function continueInterview(useFollowUp: boolean) {
    if (!session) return;
    const currentAnswer = answer.trim();
    if (!currentAnswer) {
      setAnswerError("Add or transcribe your answer before continuing.");
      return;
    }
    if (currentAnswer.length > MAX_ANSWER_LENGTH) {
      setAnswerError("Answers must be 6,000 characters or fewer.");
      return;
    }
    const nextAnswers = answers.map((item, index) => (index === current ? currentAnswer : item));
    setAnswers(nextAnswers);
    setAnswerError("");
    if (current === session.questions.length - 1) {
      await finishInterview(session, nextAnswers);
      return;
    }
    if (useFollowUp) {
      setWorking("Preparing your follow-up…");
      try {
        const result = await apiRequest<{ acknowledgement: string; question: string }>(
          "/api/follow-up",
          {
            session,
            answeredQuestion: session.questions[current].question,
            answer: currentAnswer,
            plannedQuestion: session.questions[current + 1].question,
          },
          apiKey,
        );
        const nextSession = {
          ...session,
          questions: session.questions.map((item, index) =>
            index === current + 1 ? { ...item, question: result.question } : item,
          ),
        };
        setSession(nextSession);
        setAcknowledgement(result.acknowledgement);
        setFollowUpError("");
      } catch (error) {
        const message = error instanceof Error ? error.message : "The follow-up request failed.";
        setFollowUpError(message);
        setAnswerError(`${message} You can retry the AI follow-up or continue with the prepared question.`);
        setWorking("");
        return;
      } finally {
        setWorking("");
      }
    } else {
      setAcknowledgement("");
      setFollowUpError("");
    }
    setCurrent((index) => index + 1);
    setAnswerError("");
    clearQuestionAudio();
    clearInterviewRecording();
  }

  async function retryFeedback() {
    if (!feedbackRetry) return;
    setWorking("Retrying AI feedback…");
    try {
      const result = await apiRequest<InterviewFeedback>(
        "/api/feedback",
        { session: feedbackRetry.session, answers: resultsAnswers },
        apiKey,
      );
      setFeedback(result);
      setFeedbackError("");
      setFeedbackRetry(null);
    } catch (error) {
      setFeedbackError(error instanceof Error ? error.message : "The feedback request failed.");
    } finally {
      setWorking("");
    }
  }

  function resetInterview() {
    stopCameraPreview();
    testStreamRef.current?.getTracks().forEach((track) => track.stop());
    interviewStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (testRecordingUrl) revokeObjectUrl(testRecordingUrl);
    setPage("setup");
    setResumeFile(null);
    setResumeText("");
    setJobDescription("");
    setConsent(false);
    setReadiness(null);
    setReadinessError("");
    setMicReady(false);
    setCameraReady(false);
    setTestRecordingUrl("");
    setSession(null);
    setAnswers([]);
    setCurrent(0);
    setStartedAt(null);
    setAnswerError("");
    setFollowUpError("");
    setAcknowledgement("");
    clearQuestionAudio();
    clearInterviewRecording();
    setFeedback(null);
    setFeedbackRetry(null);
    setFeedbackError("");
    setResultsAnswers([]);
    setResultsQuestions([]);
    setSidebarOpen(false);
    fullscreenExitCountRef.current = 0;
    setFullscreenExitCount(0);
    setFullscreenCountdown(null);
    setFullscreenNotice("");
  }

  const navItems: { page: AppPage; label: string; icon: NavIconName; available: boolean }[] = [
    { page: "setup", label: "Practice setup", icon: "setup", available: true },
    {
      page: "readiness",
      label: "Device check",
      icon: "devices",
      available: page !== "setup" || Boolean(readiness || readinessError || micReady || cameraReady || session),
    },
    { page: "interview", label: "Interview", icon: "interview", available: Boolean(session) },
    { page: "results", label: "Your feedback", icon: "feedback", available: Boolean(feedback) },
  ];
  const currentStageIndex = pageOrder.indexOf(page);

  const sidebar = (
    <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`} aria-label="Practice navigation and settings" id="settings-sidebar">
      <div className="sidebar-section-label">YOUR WORKSPACE</div>
      <nav aria-label="Interview stages" className="sidebar-nav">
        {navItems.map((item, index) => {
          const isCurrent = page === item.page;
          const isComplete = index < currentStageIndex || (item.page === "results" && Boolean(feedback));
          return (
            <button
              aria-current={isCurrent ? "step" : undefined}
              className={`sidebar-nav-item${isCurrent ? " is-active" : ""}${isComplete ? " is-complete" : ""}`}
              disabled={!item.available}
              key={item.page}
              onClick={() => {
                if (item.page === "interview") requestInterviewFullscreen();
                setPage(item.page);
                setSidebarOpen(false);
              }}
              type="button"
            >
              <span className="sidebar-nav-icon"><NavIcon name={item.icon} /></span>
              <span>{item.label}</span>
              {isComplete && <span aria-label="Complete" className="nav-complete-mark">✓</span>}
            </button>
          );
        })}
      </nav>
      <div className="sidebar-settings">
        <div className="sidebar-section-label sidebar-settings-label">
          <NavIcon name="settings" />
          SESSION SETTINGS
        </div>
        <h3>Groq API key</h3>
        <p>
          Use your own key instead of the server default. It is saved in this browser for future
          visits and used only for Groq requests. Avoid saving a key on a shared device.
        </p>
        <form onSubmit={saveApiKey}>
          <label className="field-label" htmlFor="api-key">API key override</label>
          <div className="key-field">
            <input
              id="api-key"
              autoComplete="off"
              maxLength={512}
              onChange={(event) => setApiKeyInput(event.target.value)}
              placeholder="Paste your Groq API key"
              type={apiKeyVisible ? "text" : "password"}
              value={apiKeyInput}
            />
            <button
              aria-label={apiKeyVisible ? "Hide API key" : "Show API key"}
              className="button-secondary key-toggle"
              onClick={() => setApiKeyVisible((visible) => !visible)}
              type="button"
            >
              {apiKeyVisible ? "Hide" : "Show"}
            </button>
          </div>
          <button className="button-primary button-full key-save" type="submit">Save key</button>
        </form>
        <p aria-live="polite" className="key-status">
          {apiKeyStatus === "loading"
            ? "Loading browser settings…"
            : apiKeyMessage || (apiKeyStatus === "saved" ? "Using your saved API key override." : "Using the server’s default API key, if configured.")}
        </p>
        <button className="button-secondary button-full" onClick={useServerDefault} type="button">
          Use server default
        </button>
        <hr className="sidebar-divider" />
        <p>AI responses use Groq. Remove sensitive details before continuing.</p>
      </div>
    </aside>
  );

  return (
    <div className={`app-layout${page === "interview" ? " is-interviewing" : ""}`}>
      {page !== "interview" && sidebar}
      {page !== "interview" && sidebarOpen && (
        <button
          aria-label="Close navigation"
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          type="button"
        />
      )}
      <div className="main-area">
        {page !== "interview" && <header className="topbar">
          <div className="topbar-tools">
            <button
              aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={sidebarOpen}
              aria-controls="settings-sidebar"
              className="button-secondary mobile-settings-button"
              onClick={() => setSidebarOpen((open) => !open)}
              type="button"
            >
              <NavIcon name={sidebarOpen ? "close" : "menu"} />
            </button>
            <a className="brand" href="/" aria-label="Face to Face home">
              <span className="brand-mark">♫</span>
              <span>face<span className="brand-light">toface</span></span>
            </a>
          </div>

        </header>}

        <main className="page-content">
          {working && <div aria-live="polite" className="info-box">{working}</div>}

          {page === "setup" && (
            <div className="setup-grid">
              <section className="intro">
                <div className="eyebrow"><span className="eyebrow-line" /> YOUR PERSONAL INTERVIEW STUDIO</div>
                <h1>Show up as your<br /><span>best self.</span></h1>
                <p className="intro-copy">
                  A little practice changes everything. Meet your virtual interviewer and get questions
                  shaped around the role you want.
                </p>
                <div className="intro-points">
                  <div>✳ &nbsp; Questions tailored to you</div>
                  <div>◖ &nbsp; Answer with your voice</div>
                  <div>↗ &nbsp; Helpful feedback after</div>
                </div>
                <div aria-hidden="true" className="intro-illustration">
                  <div className="orbit" />
                  <div className="bubble">You’ve got this!</div>
                  <div className="mini-person">
                    <div className="mini-hair" />
                    <div className="mini-face"><i /><i /><b /></div>
                    <div className="mini-body" />
                  </div>
                </div>
                <div className="intro-foot">A calmer way to get interview-ready</div>
              </section>

              <section>
                <div className="setup-panel">
                  <div className="step-label">LET’S GET YOU READY <span>01 / 02</span></div>
                  <h2>Make it yours</h2>
                  <p>Share a little context so your interviewer can make this feel like the real thing.</p>
                </div>
                <form className="setup-card" onSubmit={handleSetup}>
                  <div className="form-group">
                    <label className="form-label" htmlFor="resume">YOUR RESUME</label>
                    <input
                      accept=".pdf,.docx,.txt,.md,.rtf"
                      className="file-input"
                      id="resume"
                      onChange={handleResumeChange}
                      type="file"
                    />
                    <p className="file-meta">
                      {resumeFile
                        ? `${resumeFile.name} · ${(resumeFile.size / 1024).toFixed(0)} KB`
                        : "PDF, DOCX, TXT, MD or RTF · up to 10 MB"}
                    </p>
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="job-description">JOB DESCRIPTION</label>
                    <textarea
                      className="field"
                      id="job-description"
                      maxLength={MAX_JOB_LENGTH}
                      onChange={(event) => setJobDescription(event.target.value)}
                      placeholder="Paste or type the job description here so your questions can match the role."
                      rows={5}
                      value={jobDescription}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="difficulty">INTERVIEW DIFFICULTY</label>
                    <select
                      className="select-field"
                      id="difficulty"
                      onChange={(event) => setDifficulty(event.target.value as Difficulty)}
                      value={difficulty}
                    >
                      <option value="easy">Easy · 7 questions</option>
                      <option value="medium">Medium · 10 questions</option>
                      <option value="hard">Hard · 15 questions</option>
                    </select>
                  </div>
                  <label className="consent-row">
                    <input checked={consent} onChange={(event) => setConsent(event.target.checked)} type="checkbox" />
                    <span>
                      I agree to send my resume and job description to Groq for interview question generation
                      and feedback. My spoken answers will also be sent to Groq for transcription, follow-up
                      questions, and feedback. Microphone and camera checks are tested in this browser and
                      are not sent to Groq. Interview questions and transcripts stay in this browser tab and
                      are cleared when I exit or start another practice session. I can remove sensitive
                      details before continuing.
                    </span>
                  </label>
                  <p className="file-meta">
                    Before starting, we’ll check your internet connection, microphone, and camera.
                    Device checks stay in this browser and are not sent to Groq.
                  </p>
                  {setupError && <div className="error-box" role="alert">{setupError}</div>}
                  <button className="button-primary button-full" disabled={Boolean(working)} type="submit">
                    Meet your interviewer &nbsp; →
                  </button>
                  <div className="local-note">
                    ⌑ AI processing uses Groq. Interview progress lives in this browser tab and is cleared
                    when you exit or start another practice session.
                  </div>
                </form>
              </section>
            </div>
          )}

          {page === "readiness" && (
            <section className="center-content">
              <div className="eyebrow">LET’S CHECK YOUR SETUP</div>
              <h1>Ready when you are.</h1>
              <p>Check your connection, microphone, and camera before meeting your interviewer.</p>
              <div className="panel">
                <h2>Connection &amp; AI service</h2>
                <div className="success-box">The Face to Face interview studio is running.</div>
                {readiness && (
                  <div className={readiness.ok ? "success-box" : "error-box"} role="status">
                    {readiness.detail}
                  </div>
                )}
                {readinessError && <div className="error-box" role="alert">{readinessError}</div>}
                <button className="button-secondary" disabled={Boolean(working)} onClick={() => void runReadinessCheck()} type="button">
                  Retry connection check
                </button>
              </div>
              <div className="device-grid">
                <div className="panel device-panel">
                  <h2>Microphone</h2>
                  <p>Record a short test. This recording stays in your browser and is not sent to Groq.</p>
                  {micReady && !micError && <div className="success-box">Microphone recording captured on this device.</div>}
                  {micError && <div className="error-box" role="alert">{micError}</div>}
                  {testRecordingUrl && <audio controls src={testRecordingUrl} />}
                  <div className="device-controls">
                    <button
                      className="button-secondary"
                      disabled={isTestRecording}
                      onClick={() => void startMicrophoneTest()}
                      type="button"
                    >
                      {isTestRecording ? "Recording test…" : "Test microphone"}
                    </button>
                    {isTestRecording && (
                      <button className="button-secondary" onClick={() => testRecorderRef.current?.stop()} type="button">
                        Stop recording
                      </button>
                    )}
                  </div>
                </div>
                <div className="panel device-panel">
                  <h2>Camera</h2>
                  <p>Preview your camera before the interview. The preview stays in your browser.</p>
                  {cameraReady ? (
                    <>
                      <video autoPlay className="device-preview" muted playsInline ref={videoRef} />
                      <div className="success-box">Camera preview is ready.</div>
                    </>
                  ) : (
                    <div className="info-box">Allow camera access to preview your camera.</div>
                  )}
                  {cameraError && <div className="error-box" role="alert">{cameraError}</div>}
                  <div className="device-controls">
                    {!cameraReady ? (
                      <button className="button-secondary" onClick={() => void startCameraPreview()} type="button">Camera preview</button>
                    ) : (
                      <button className="button-secondary" onClick={stopCameraPreview} type="button">Stop preview</button>
                    )}
                  </div>
                </div>
              </div>
              <div className="panel">
                <p className="results-footnote">
                  Microphone and camera tests run locally in your browser. The microphone recording used
                  for an interview answer is sent to Groq only when you choose Transcribe.
                </p>
                <button
                  className="button-primary"
                  disabled={!readiness?.ok || !micReady || !cameraReady || Boolean(working)}
                  onClick={startInterview}
                  type="button"
                >
                  Continue to interview &nbsp; →
                </button>
                <button className="button-secondary" onClick={() => setPage("setup")} style={{ marginLeft: 10 }} type="button">
                  Back to setup
                </button>
              </div>
            </section>
          )}

          {page === "interview" && session && question && (
            <section>
              <div className="session-header">
                <div className="session-label">● PRACTICE SESSION</div>
                <div className="session-timer">
                  {String(Math.floor(elapsedSeconds / 60)).padStart(2, "0")}:
                  {String(elapsedSeconds % 60).padStart(2, "0")}
                </div>
              </div>
              {fullscreenNotice && (
                <div className="info-box fullscreen-exit-notice" role="status">
                  <span>
                    {fullscreenNotice}
                    {fullscreenCountdown !== null && fullscreenExitCount < MAX_FULLSCREEN_EXITS
                      ? ` Returning to fullscreen in ${fullscreenCountdown} ${fullscreenCountdown === 1 ? "second" : "seconds"}.`
                      : fullscreenCountdown !== null
                        ? ` Returning to the homepage in ${fullscreenCountdown} ${fullscreenCountdown === 1 ? "second" : "seconds"}.`
                        : ""}
                  </span>
                </div>
              )}
              {tabReturnNotice && (
                <div className="info-box tab-return-notice" role="status">
                  <span>
                    You returned to the interview after leaving this tab. Your browser controls tab switching;
                    fullscreen cannot lock other tabs.
                  </span>
                  <button className="button-secondary" onClick={() => setTabReturnNotice(false)} type="button">
                    Dismiss
                  </button>
                </div>
              )}
              <div className="interview-grid">
                <div>
                  <div className="interviewer-controls">
                    <label className="field-label" htmlFor="voice">INTERVIEWER VOICE</label>
                    <select
                      className="select-field"
                      id="voice"
                      onChange={(event) => setVoice(event.target.value as "autumn" | "troy")}
                      value={voice}
                    >
                      <option value="autumn">Avery Chen · Autumn</option>
                      <option value="troy">Alex Chen · Troy</option>
                    </select>
                  </div>
                  <div className="interviewer-controls">
                    <label className="consent-row">
                      <input checked={soundOn} onChange={(event) => setSoundOn(event.target.checked)} type="checkbox" />
                      <span>Sound on</span>
                    </label>
                  </div>
                  <InterviewerAvatar voice={voice} />
                  <p className="file-meta">Available voice output depends on Groq’s text-to-speech service.</p>
                </div>
                <div>
                  <div className="conversation-header">
                    <div className="step-label">YOUR CONVERSATION</div>
                    <h2>{current === 0 ? "Let’s get started" : "Let’s talk about the role"}</h2>
                    <div className="progress-label">QUESTION {current + 1} OF {questionCount}</div>
                    <div className="progress-track">
                      <span style={{ width: `${((current + 1) / questionCount) * 100}%` }} />
                    </div>
                  </div>
                  <div className="question-card">
                    <div className="question-category">{question.category}</div>
                    <div className="question-number">{String(current + 1).padStart(2, "0")}</div>
                    <div className="question-text">{question.question}</div>
                  </div>
                  <div className="answer-actions">
                    <button className="button-secondary" disabled={!soundOn || Boolean(working)} onClick={() => void playQuestion()} type="button">
                      ↻ Hear that again
                    </button>
                    {acknowledgement && <span className="file-meta">{acknowledgement}</span>}
                  </div>
                  {questionAudioUrl && <audio autoPlay controls src={questionAudioUrl} />}

                  <div className="answer-label">YOUR SPOKEN ANSWER</div>
                  <div className="answer-actions">
                    {!isInterviewRecording ? (
                      <button className="button-secondary" disabled={Boolean(working)} onClick={() => void startInterviewRecording()} type="button">
                        Record your answer
                      </button>
                    ) : (
                      <button className="button-secondary" onClick={stopInterviewRecording} type="button">
                        Stop recording
                      </button>
                    )}
                    {interviewRecording && (
                      <>
                        {interviewRecordingUrl && <audio controls src={interviewRecordingUrl} />}
                        <button className="button-secondary" disabled={Boolean(working)} onClick={() => void transcribeInterviewRecording()} type="button">
                          {transcriptionError ? "Retry transcription" : "Transcribe recording"}
                        </button>
                      </>
                    )}
                  </div>
                  {transcriptionError && <div aria-live="polite" className="error-box" role="alert">{transcriptionError}</div>}
                  <label className="field-label" htmlFor="answer">Review and edit your answer transcript</label>
                  <textarea
                    className="answer-area"
                    id="answer"
                    maxLength={MAX_ANSWER_LENGTH}
                    onChange={(event) => updateAnswer(event.target.value)}
                    placeholder="Your spoken words will appear here after you record and transcribe your answer. You can also type your answer."
                    value={answer}
                  />
                  <p className="hint">{QUESTION_HINTS[current % QUESTION_HINTS.length]}</p>
                  {answerError && <div className="error-box" role="alert">{answerError}</div>}
                  <div className="answer-actions">
                    {followUpError && (
                      <button className="button-secondary" disabled={Boolean(working)} onClick={() => void continueInterview(true)} type="button">
                        Retry AI follow-up
                      </button>
                    )}
                    {followUpError && (
                      <button className="button-secondary" disabled={Boolean(working)} onClick={() => void continueInterview(false)} type="button">
                        Continue with prepared question
                      </button>
                    )}
                    <button
                      className="button-primary"
                      disabled={Boolean(working)}
                      onClick={() => void continueInterview(true)}
                      type="button"
                    >
                      {current === questionCount - 1 ? "Finish interview" : followUpError ? "Retry AI follow-up" : "Continue"} &nbsp; →
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {page === "results" && feedback && (
            <section className="center-content">
              <div className="results-top">✳ &nbsp; THAT’S A WRAP &nbsp; ✳</div>
              <h1 className="results-title">Interview complete.<br /><span>You showed up.</span></h1>
              {feedbackError && (
                <div className="error-box" role="alert">
                  {EMPTY_FEEDBACK_ERROR} {feedbackError} General practice guidance is shown below.
                  {feedbackRetry && (
                    <button className="button-secondary" disabled={Boolean(working)} onClick={() => void retryFeedback()} style={{ marginLeft: 12 }} type="button">
                      Retry AI feedback
                    </button>
                  )}
                </div>
              )}
              <p>
                You finished the interview and answered {answeredCount} of {resultsQuestions.length} questions in {duration}.
                {feedbackError
                  ? " These notes are general practice guidance."
                  : " Your answers were reviewed against the resume and job description you provided."}
              </p>
              <div className="metrics">
                <div className="metric"><div className="metric-label">Questions answered</div><div className="metric-value">{answeredCount}/{resultsQuestions.length}</div></div>
                <div className="metric"><div className="metric-label">Avg. words per answer</div><div className="metric-value">{averageWords}</div></div>
                <div className="metric"><div className="metric-label">Practice time</div><div className="metric-value">{duration}</div></div>
              </div>
              <div className="panel">
                <h2>Overall interview feedback</h2>
                <p>{feedback.overallSummary}</p>
                <div className="feedback-columns">
                  <div><h3>What went well</h3><ul>{feedback.strengths.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
                  <div><h3>For next time</h3><ul>{feedback.improvements.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
                </div>
              </div>
              <div className="panel">
                <h2>Feedback for each question</h2>
                <p className="file-meta">Review your answer, what worked, and a sample answer approach.</p>
                {resultsQuestions.map((item, index) => {
                  const detail = feedback.questionFeedback[index];
                  return (
                    <details className="feedback-item" key={`${index}-${item.question}`}>
                      <summary>{String(index + 1).padStart(2, "0")} · {item.question}</summary>
                      <p><span className="feedback-label">Your answer</span><br />{resultsAnswers[index] || "No answer transcript was captured."}</p>
                      <p className="results-footnote">
                        Relevance: {detail?.relevance?.replaceAll("_", " ") || "not assessed"} ·
                        {" "}Clarity: {detail?.clarity?.replaceAll("_", " ") || "not assessed"}
                      </p>
                      <p><span className="feedback-label">What went well</span><br />{detail?.whatWentWell || "This question is an opportunity to share a relevant example."}</p>
                      <p><span className="feedback-label">Grammar &amp; wording (transcript)</span><br />{detail?.grammarNote || "Transcript wording was not assessed."}</p>
                      <p><span className="feedback-label">For next time</span><br />{detail?.improveNext || "Connect your actions to an outcome."}</p>
                      <p><span className="feedback-label">Approximate example answer</span><br />{detail?.exampleAnswer || "Describe the situation, your actions, and the result based on your experience."}</p>
                    </details>
                  );
                })}
                <p className="results-footnote">
                  AI feedback is a practice aid, not a hiring assessment or verified technical grade.
                  Audio delivery such as pronunciation, pace, and tone is not assessed.
                </p>
              </div>
              <div className="panel">
                <h2>Review my answers</h2>
                {resultsQuestions.map((item, index) => (
                  <p key={`review-${index}`}><strong>{String(index + 1).padStart(2, "0")} · {item.question}</strong><br />{resultsAnswers[index] || "You skipped this one — that’s okay."}</p>
                ))}
              </div>
              <button className="button-primary button-full" onClick={resetInterview} type="button">
                Practice again &nbsp; →
              </button>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
