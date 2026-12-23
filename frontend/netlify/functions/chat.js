import { SYSTEM_PROMPT } from "../../../backend/systemPrompt.js";

const GEMINI_MODEL = "gemini-2.5-flash";
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 2000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

function getApiKey() {
  return (
    globalThis.Netlify?.env?.get?.("API") ||
    process.env.API ||
    ""
  ).trim();
}

function sanitizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) return [];
  return rawMessages
    .filter(
      (m) =>
        m &&
        typeof m === "object" &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
    )
    .slice(-MAX_MESSAGES)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, MAX_MESSAGE_CHARS),
    }));
}

async function callGemini(apiKey, messages) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || `Gemini API returned HTTP ${response.status}`);
  }

  const reply = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || "")
    .join("")
    .trim();

  if (!reply) throw new Error("Gemini returned an empty response.");
  return reply;
}

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const pathname = new URL(req.url).pathname;

  if (req.method === "GET" && pathname.endsWith("/status")) {
    return jsonResponse({ configured: Boolean(getApiKey()) });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    return jsonResponse(
      {
        error: "Chatbot is not configured yet.",
        code: "NOT_CONFIGURED",
        hint: "Add the API environment variable in Netlify site settings and redeploy.",
      },
      503
    );
  }

  const body = await req.json().catch(() => ({}));
  const messages = sanitizeMessages(body?.messages);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return jsonResponse({ error: "Please provide at least one user message." }, 400);
  }

  try {
    const reply = await callGemini(apiKey, messages);
    return jsonResponse({ reply });
  } catch (err) {
    console.error("[chat function error]", err);
    return jsonResponse(
      { error: err?.message || "Failed to get a response from Gemini." },
      502
    );
  }
};

export const config = {
  path: ["/api/chat", "/api/chat/status"],
};
