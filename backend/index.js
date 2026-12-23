import "dotenv/config";
import express from "express";
import { SYSTEM_PROMPT } from "./systemPrompt.js";

const app = express();
const PORT = process.env.PORT || 5000;
const GEMINI_MODEL = "gemini-2.5-flash";
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 2000;

app.use(express.json({ limit: "256kb" }));

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

function getApiKey() {
  return (process.env.AI_API_KEY || "").trim();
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

app.get("/", (req, res) => {
  res.send("Hello World");
});

app.get("/api/chat/status", (req, res) => {
  res.json({ configured: Boolean(getApiKey()) });
});

app.post("/api/chat", async (req, res) => {
  const apiKey = getApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: "Chatbot is not configured yet.",
      code: "NOT_CONFIGURED",
      hint: "Add AI_API_KEY in backend/.env and restart the backend server.",
    });
  }

  const messages = sanitizeMessages(req.body?.messages);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return res.status(400).json({ error: "Please provide at least one user message." });
  }

  try {
    const reply = await callGemini(apiKey, messages);
    res.json({ reply });
  } catch (err) {
    console.error("[chat error]", err);
    res.status(502).json({
      error: err?.message || "Failed to get a response from Gemini.",
    });
  }
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  console.log(getApiKey() ? "Chatbot ready" : "Chatbot waiting for AI_API_KEY in backend/.env");
});
