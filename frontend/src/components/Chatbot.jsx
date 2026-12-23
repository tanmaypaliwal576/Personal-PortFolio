import { useState, useEffect, useRef, useCallback } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MessageSquare, X, Send, Square, RotateCcw, Sparkles, AlertCircle } from "lucide-react";
import "../styles/Chatbot.css";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

const STARTER_PROMPTS = [
  "What projects has Tanmay built?",
  "Tell me about his tech stack",
  "Summarize his experience & education",
];

/* ------------------------------------------------------------------ */
/*  Lightweight safe markdown renderer (no dangerouslySetInnerHTML)    */
/* ------------------------------------------------------------------ */
function renderInline(text) {
  const parts = [];
  const regex =
    /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|mailto:|tel:)[^\s)]+\)|https?:\/\/[^\s)]+|[\w.+-]+@[\w-]+\.[\w.-]+|\+\d{1,3}[\s-]?\d{4,5}[\s-]?\d{5})/g;
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(((?:https?:\/\/|mailto:|tel:)[^\s)]+)\)$/.exec(token);
      if (linkMatch) {
        const isDirect =
          linkMatch[2].startsWith("mailto:") || linkMatch[2].startsWith("tel:");
        parts.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target={isDirect ? undefined : "_blank"}
            rel={isDirect ? undefined : "noreferrer"}
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        parts.push(token);
      }
    } else if (/^https?:\/\//.test(token)) {
      const cleanUrl = token.replace(/[.,;:]+$/, "");
      const trailing = token.slice(cleanUrl.length);
      parts.push(
        <a key={key++} href={cleanUrl} target="_blank" rel="noreferrer">
          {cleanUrl}
        </a>
      );
      if (trailing) parts.push(trailing);
    } else if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(token)) {
      const cleanEmail = token.replace(/[.,;:]+$/, "");
      const trailing = token.slice(cleanEmail.length);
      parts.push(
        <a key={key++} href={`mailto:${cleanEmail}`}>
          {cleanEmail}
        </a>
      );
      if (trailing) parts.push(trailing);
    } else if (/^\+\d/.test(token)) {
      const telHref = `tel:${token.replace(/[\s-]/g, "")}`;
      parts.push(
        <a key={key++} href={telHref}>
          {token}
        </a>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function FormattedMessage({ text, showCaret = false }) {
  const lines = text.split("\n");
  const blocks = [];
  let listItems = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: "list", key: blockKey++, items: listItems });
      listItems = [];
    }
  };

  lines.forEach((rawLine) => {
    const line = rawLine.trimEnd();
    const bulletMatch = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
    } else {
      flushList();
      if (line.trim().length > 0) {
        blocks.push({ type: "p", key: blockKey++, content: line });
      }
    }
  });
  flushList();

  if (blocks.length === 0) {
    return showCaret ? <span className="chatbot-caret" aria-hidden="true" /> : null;
  }

  return (
    <>
      {blocks.map((block, bIdx) => {
        const isLastBlock = bIdx === blocks.length - 1;
        if (block.type === "list") {
          return (
            <ul key={block.key} className="chatbot-md-list">
              {block.items.map((item, idx) => (
                <li key={idx}>
                  {renderInline(item)}
                  {showCaret && isLastBlock && idx === block.items.length - 1 && (
                    <span className="chatbot-caret" aria-hidden="true" />
                  )}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={block.key} className="chatbot-md-p">
            {renderInline(block.content)}
            {showCaret && isLastBlock && (
              <span className="chatbot-caret" aria-hidden="true" />
            )}
          </p>
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Chatbot widget (docked right edge, matches portfolio design)       */
/* ------------------------------------------------------------------ */
export default function Chatbot({ isOpen, onToggle }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamingId, setStreamingId] = useState(null);
  const [streamingText, setStreamingText] = useState("");
  const [error, setError] = useState(null);
  const [status, setStatus] = useState({ checked: false, configured: true });

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const streamTimerRef = useRef(null);
  const streamTargetRef = useRef({ id: null, fullText: "" });

  const stopStreaming = useCallback((completeText = false) => {
    if (streamTimerRef.current) {
      clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    const { id, fullText } = streamTargetRef.current;
    if (completeText && id && fullText) {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, content: fullText } : m))
      );
    }
    streamTargetRef.current = { id: null, fullText: "" };
    setStreamingId(null);
    setStreamingText("");
  }, []);

  const animateReply = useCallback(
    (fullText) => {
      const msgId = `${Date.now()}-a`;
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reducedMotion || !fullText) {
        setMessages((prev) => [
          ...prev,
          { id: msgId, role: "assistant", content: fullText },
        ]);
        return;
      }

      streamTargetRef.current = { id: msgId, fullText };
      setMessages((prev) => [
        ...prev,
        { id: msgId, role: "assistant", content: "" },
      ]);
      setStreamingId(msgId);
      setStreamingText("");

      // Tokenize smoothly into small chunks so typing feels crisp and ChatGPT-like
      let index = 0;
      const step = () => {
        if (streamTargetRef.current.id !== msgId) return;

        // Reveal 2–5 characters at a time, slightly faster on longer replies
        const remaining = fullText.length - index;
        const baseChunk = fullText.length > 360 ? 5 : fullText.length > 180 ? 3 : 2;
        let nextIndex = Math.min(index + baseChunk, fullText.length);

        // Gently avoid splitting right before a closing space for cleaner word cadence
        const lastChar = fullText[nextIndex - 1];
        index = nextIndex;
        const current = fullText.slice(0, index);
        setStreamingText(current);

        if (index >= fullText.length) {
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, content: fullText } : m))
          );
          streamTargetRef.current = { id: null, fullText: "" };
          streamTimerRef.current = null;
          setStreamingId(null);
          setStreamingText("");
          return;
        }

        // Subtle pause on punctuation for natural rhythm
        let delay = remaining < 30 ? 22 : 16;
        if (lastChar === "." || lastChar === "!" || lastChar === "?") delay = 90;
        else if (lastChar === "," || lastChar === ":" || lastChar === "\n") delay = 48;

        streamTimerRef.current = setTimeout(step, delay);
      };

      step();
    },
    []
  );

  useEffect(() => {
    return () => {
      if (streamTimerRef.current) clearTimeout(streamTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let alive = true;

    fetch(`${API_BASE}/api/chat/status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive) return;
        if (data) {
          setStatus({ checked: true, configured: Boolean(data.configured) });
        } else {
          setStatus((prev) => ({ ...prev, checked: true }));
        }
      })
      .catch(() => {
        if (alive) setStatus((prev) => ({ ...prev, checked: true }));
      });

    const timer = setTimeout(() => {
      textareaRef.current?.focus();
    }, 180);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onToggle(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onToggle]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: streamingId ? "auto" : "smooth",
    });
  }, [messages, loading, streamingText, streamingId, error]);

  // Auto-resize textarea height cleanly without showing a scrollbar for short input
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, 120);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 120 ? "auto" : "hidden";
  }, [input]);

  const requestReply = useCallback(
    async (history, retryContent) => {
      setError(null);
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: history.map(({ role, content: c }) => ({ role, content: c })),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.code === "NOT_CONFIGURED") {
            setStatus({ checked: true, configured: false });
          }
          throw new Error(
            data.hint || data.error || "Unable to reach the assistant right now."
          );
        }
        setStatus({ checked: true, configured: true });
        setLoading(false);
        animateReply(data.reply);
      } catch (err) {
        setError({
          message: err?.message || "Something went wrong. Please try again.",
          retryContent,
        });
        setLoading(false);
      }
    },
    [animateReply]
  );

  const sendMessage = useCallback(
    (textOverride) => {
      const content = (textOverride ?? input).trim();
      if (!content || loading) return;

      if (streamingId) stopStreaming(true);

      const nextHistory = [
        ...messages,
        { id: `${Date.now()}-u`, role: "user", content },
      ];
      setMessages(nextHistory);
      setInput("");
      requestReply(nextHistory, content);
    },
    [input, loading, messages, streamingId, stopStreaming, requestReply]
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleClear = () => {
    stopStreaming(false);
    setMessages([]);
    setError(null);
    textareaRef.current?.focus();
  };

  const handleStopClick = () => {
    if (!streamingId) return;
    const partial = streamingText;
    const id = streamingId;
    stopStreaming(false);
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content: partial } : m))
    );
  };

  const handleRetry = () => {
    if (!error?.retryContent || loading) return;
    const retryText = error.retryContent;
    const baseHistory = messages.filter(
      (msg, idx) =>
        !(
          idx === messages.length - 1 &&
          msg.role === "user" &&
          msg.content === retryText
        )
    );
    const nextHistory = [
      ...baseHistory,
      { id: `${Date.now()}-u`, role: "user", content: retryText },
    ];
    setMessages(nextHistory);
    requestReply(nextHistory, retryText);
  };

  const isUnconfigured = status.checked && status.configured === false;

  return (
    <>
      {/* Floating docked trigger (bottom-right) */}
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            key="chatbot-launcher"
            type="button"
            className="chatbot-launcher"
            onClick={() => onToggle(true)}
            aria-label="Open AI assistant"
            aria-expanded={isOpen}
            initial={{ opacity: 0, y: 16, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.92 }}
            transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <span className="chatbot-launcher-icon" aria-hidden="true">
              <MessageSquare size={17} />
              <span
                className={`chatbot-status-dot ${isUnconfigured ? "is-idle" : ""}`}
              />
            </span>
            <span className="chatbot-launcher-label">Ask AI</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Slide-in right-side chat panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.aside
            key="chatbot-panel"
            className="chatbot-panel"
            role="dialog"
            aria-label="AI Portfolio Assistant"
            aria-modal="false"
            initial={{ opacity: 0, y: 20, x: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, x: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, x: 12, scale: 0.97 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="chatbot-accent-bar" aria-hidden="true" />

            <header className="chatbot-header">
              <div className="chatbot-header-info">
                <div className="chatbot-avatar" aria-hidden="true">
                  <Sparkles size={15} />
                </div>
                <div>
                  <h2 className="chatbot-title">Tanmay AI</h2>
                  <p className="chatbot-subtitle">
                    <span
                      className={`chatbot-sub-dot ${isUnconfigured ? "is-idle" : ""}`}
                      aria-hidden="true"
                    />
                    {isUnconfigured ? "Awaiting API key setup" : "Online · Portfolio assistant"}
                  </p>
                </div>
              </div>

              <div className="chatbot-header-actions">
                {messages.length > 0 && (
                  <button
                    type="button"
                    className="chatbot-icon-btn"
                    onClick={handleClear}
                    aria-label="Clear conversation"
                    title="Clear conversation"
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="chatbot-icon-btn"
                  onClick={() => onToggle(false)}
                  aria-label="Close chat"
                  title="Close (Esc)"
                >
                  <X size={17} />
                </button>
              </div>
            </header>

            <div className="chatbot-messages" role="log" aria-live="polite">
              {messages.length === 0 ? (
                <div className="chatbot-empty">
                  <p className="chatbot-empty-kicker">Hey! 👋 Welcome to Tanmay Paliwal&rsquo;s portfolio.</p>
                  <p className="chatbot-empty-copy">
                    I&rsquo;m Tanmay AI, your personal guide to exploring Tanmay&rsquo;s
                    technical journey. Ask me about his Full Stack skills, AI &amp;
                    RAG projects, internship and teaching experience, certifications,
                    or live demos.
                  </p>

                  {isUnconfigured && (
                    <div className="chatbot-setup-note">
                      <AlertCircle size={14} />
                      <span>
                        Paste your API key in <code>backend/.env</code> and your
                        system prompt in <code>backend/systemPrompt.js</code> to
                        activate replies.
                      </span>
                    </div>
                  )}

                  <div className="chatbot-suggestions">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        className="chatbot-chip"
                        onClick={() => sendMessage(prompt)}
                        disabled={loading}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((msg) => {
                    const isStreamingThis = msg.id === streamingId;
                    const displayContent = isStreamingThis ? streamingText : msg.content;
                    return (
                      <motion.div
                        key={msg.id}
                        className={`chatbot-msg chatbot-msg-${msg.role}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                      >
                        {msg.role === "assistant" && (
                          <span
                            className={`chatbot-msg-badge ${isStreamingThis ? "is-streaming" : ""}`}
                            aria-hidden="true"
                          >
                            TP
                          </span>
                        )}
                        <div className="chatbot-bubble">
                          {msg.role === "assistant" ? (
                            <FormattedMessage
                              text={displayContent}
                              showCaret={isStreamingThis}
                            />
                          ) : (
                            <p className="chatbot-md-p">{msg.content}</p>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}

                  {loading && (
                    <div className="chatbot-msg chatbot-msg-assistant">
                      <span className="chatbot-msg-badge is-thinking" aria-hidden="true">
                        TP
                      </span>
                      <div className="chatbot-bubble chatbot-typing" aria-label="Thinking">
                        <span />
                        <span />
                        <span />
                      </div>
                    </div>
                  )}
                </>
              )}

              {error && (
                <div className="chatbot-error" role="alert">
                  <AlertCircle size={14} className="chatbot-error-icon" />
                  <div className="chatbot-error-body">
                    <p>{error.message}</p>
                    <button
                      type="button"
                      className="chatbot-retry-btn"
                      onClick={handleRetry}
                      disabled={loading}
                    >
                      Try again
                    </button>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            <form className="chatbot-composer" onSubmit={handleSubmit}>
              <textarea
                ref={textareaRef}
                className="chatbot-input"
                rows={1}
                placeholder="Ask a question..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={2000}
                disabled={loading}
                aria-label="Message input"
              />
              {streamingId ? (
                <button
                  type="button"
                  className="chatbot-send-btn is-stop"
                  onClick={handleStopClick}
                  aria-label="Stop generating"
                  title="Stop generating"
                >
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="chatbot-send-btn"
                  disabled={loading || !input.trim()}
                  aria-label="Send message"
                >
                  <Send size={15} />
                </button>
              )}
            </form>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
