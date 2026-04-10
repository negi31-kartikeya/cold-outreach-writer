import { useState, useEffect, useCallback } from "react";

const TONES = [
  { key: "formal", label: "Formal & Professional", emoji: "🏢", color: "#1a365d" },
  { key: "warm", label: "Warm & Conversational", emoji: "☕", color: "#744210" },
  { key: "bold", label: "Bold & Confident", emoji: "🚀", color: "#553c9a" },
];

const SYSTEM_PROMPT = `You are an expert career coach and email copywriter. You write cold outreach emails to recruiting managers on behalf of a job applicant.

RULES:
- Write exactly 2-3 paragraphs, each 3-4 sentences max.
- The email should feel personal, not templated.
- Reference SPECIFIC skills/experiences from the CV that match the JD.
- Include a clear call to action (request for a call, meeting, etc.).
- Do NOT include a subject line in the body — it will be requested separately.
- Do NOT use filler like "I came across your posting" — be direct.
- Sign off with just the applicant's first name.

You will be given a TONE to write in:
- "formal": Corporate, polished, measured. Think McKinsey cover letter energy.
- "warm": Friendly, enthusiastic, human. Think a message you'd send to a mentor.
- "bold": Assertive, punchy, confident. Think startup founder pitch energy.

Respond with ONLY the email body text. No markdown, no labels, no preamble.`;

const SUBJECT_PROMPT = `You write email subject lines. Given a cold outreach email to a recruiting manager, write ONE short punchy subject line (under 8 words). Respond with ONLY the subject line text. No quotes, no labels.`;

const font = "'Instrument Sans', 'Segoe UI', sans-serif";
const mono = "'DM Mono', 'Menlo', monospace";

async function callClaude(apiKey, messages, system) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      system,
      messages,
    }),
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "API error");
  return data.content.map((b) => b.text || "").join("\n");
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("Failed to read file"));
    if (file.type === "application/pdf") {
      r.onload = () => resolve(`[PDF_BASE64]:${r.result.split(",")[1]}`);
      r.readAsDataURL(file);
    } else {
      r.onload = () => resolve(r.result);
      r.readAsText(file);
    }
  });
}

async function extractPDFText(apiKey, base64) {
  return callClaude(apiKey,
    [{
      role: "user",
      content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
        { type: "text", text: "Extract ALL text from this PDF. Return the full content as plain text." },
      ],
    }],
    "You extract text from documents. Return only the extracted text."
  );
}

export default function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem("cw_api_key") || "");
  const [keyVisible, setKeyVisible] = useState(false);
  const [cv, setCv] = useState(() => localStorage.getItem("cw_cv") || "");
  const [cvLoading, setCvLoading] = useState(false);
  const [jdText, setJdText] = useState("");
  const [jdMode, setJdMode] = useState("paste");
  const [jdUrl, setJdUrl] = useState("");
  const [jdFile, setJdFile] = useState(null);
  const [variants, setVariants] = useState([]);
  const [subjects, setSubjects] = useState({});
  const [activeVariant, setActiveVariant] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState("");
  const [editedVariants, setEditedVariants] = useState({});
  const [copied, setCopied] = useState(false);

  const saveApiKey = (val) => {
    setApiKey(val);
    localStorage.setItem("cw_api_key", val);
  };

  const handleCvUpload = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!apiKey.trim()) return alert("Enter your API key first — it's needed to extract PDF text.");
    setCvLoading(true);
    try {
      const raw = await readFileAsText(file);
      let text = raw;
      if (raw.startsWith("[PDF_BASE64]:")) {
        text = await extractPDFText(apiKey, raw.replace("[PDF_BASE64]:", ""));
      }
      localStorage.setItem("cw_cv", text);
      setCv(text);
    } catch (err) {
      alert("Failed to process CV: " + err.message);
    }
    setCvLoading(false);
  }, [apiKey]);

  const clearCv = () => {
    localStorage.removeItem("cw_cv");
    setCv("");
  };

  const resolveJD = useCallback(async () => {
    if (jdMode === "paste") {
      if (!jdText.trim()) throw new Error("Paste a job description first.");
      return jdText;
    }
    if (jdMode === "url") {
      if (!jdUrl.trim()) throw new Error("Enter a URL.");
      // For URL mode, we ask Claude to search & extract
      return callClaude(apiKey,
        [{ role: "user", content: `Find and extract the full job description from this URL: ${jdUrl.trim()}. Return ONLY the job description text.` }],
        "Extract job description text from web pages. Return only the JD content."
      );
    }
    if (jdMode === "file" && jdFile) {
      const raw = await readFileAsText(jdFile);
      if (raw.startsWith("[PDF_BASE64]:")) return extractPDFText(apiKey, raw.replace("[PDF_BASE64]:", ""));
      return raw;
    }
    throw new Error("No job description provided.");
  }, [jdMode, jdText, jdUrl, jdFile, apiKey]);

  const generate = useCallback(async () => {
    if (!apiKey.trim()) return alert("Enter your Anthropic API key first.");
    if (!cv) return alert("Upload your CV first.");
    setGenerating(true);
    setVariants([]);
    setSubjects({});
    setEditedVariants({});
    setActiveVariant(0);

    try {
      setGenProgress("Reading job description…");
      const jd = await resolveJD();

      const results = [];
      for (let i = 0; i < TONES.length; i++) {
        const tone = TONES[i];
        setGenProgress(`Writing ${tone.label} variant (${i + 1}/3)…`);
        const body = await callClaude(apiKey,
          [{ role: "user", content: `TONE: ${tone.key}\n\n---CV---\n${cv}\n\n---JOB DESCRIPTION---\n${jd}` }],
          SYSTEM_PROMPT
        );
        results.push(body);
        // Generate subject line async
        callClaude(apiKey, [{ role: "user", content: body }], SUBJECT_PROMPT)
          .then((subj) => setSubjects((p) => ({ ...p, [i]: subj.trim() })));
      }
      setVariants(results);
    } catch (err) {
      alert("Error: " + err.message);
    }
    setGenerating(false);
    setGenProgress("");
  }, [apiKey, cv, resolveJD]);

  const currentBody = editedVariants[activeVariant] ?? variants[activeVariant] ?? "";
  const currentSubject = subjects[activeVariant] ?? "";

  const copyEmail = () => {
    const full = currentSubject ? `Subject: ${currentSubject}\n\n${currentBody}` : currentBody;
    try {
      const ta = document.createElement("textarea");
      ta.value = full;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this email:", full);
    }
  };

  const s = {
    shell: { fontFamily: font, maxWidth: 720, margin: "0 auto", padding: "2rem 1.5rem", color: "#1a1a18" },
    header: { marginBottom: "2rem", borderBottom: "2px solid #1a1a18", paddingBottom: "1rem" },
    title: { fontSize: "1.75rem", fontWeight: 700, letterSpacing: "-0.03em" },
    subtitle: { fontSize: "0.85rem", color: "#6b6b60", marginTop: "0.25rem", fontFamily: mono },
    section: { marginBottom: "1.5rem" },
    label: { fontSize: "0.7rem", fontFamily: mono, textTransform: "uppercase", letterSpacing: "0.1em", color: "#6b6b60", marginBottom: "0.5rem", display: "block" },
    row: { display: "flex", alignItems: "center", gap: "0.75rem", padding: "0.75rem 1rem", border: "1px solid #d4d4c8", borderRadius: "6px", background: "#f0f0ea" },
    dot: (on) => ({ width: 8, height: 8, borderRadius: "50%", background: on ? "#2d6a30" : "#b0b0a0", flexShrink: 0 }),
    btn: (bg = "#1a1a18", fg = "#fafaf8") => ({ fontFamily: mono, fontSize: "0.75rem", padding: "0.4rem 0.85rem", border: "none", borderRadius: "4px", background: bg, color: fg, cursor: "pointer" }),
    input: { width: "100%", fontFamily: mono, fontSize: "0.85rem", padding: "0.6rem 0.75rem", border: "1px solid #d4d4c8", borderRadius: "6px", background: "#fff", boxSizing: "border-box" },
    textarea: { width: "100%", fontFamily: font, fontSize: "0.9rem", padding: "0.75rem", border: "1px solid #d4d4c8", borderRadius: "6px", resize: "vertical", minHeight: "120px", background: "#fff", boxSizing: "border-box", lineHeight: 1.6 },
    modeTab: (a) => ({ fontFamily: mono, fontSize: "0.7rem", padding: "0.35rem 0.75rem", border: a ? "1px solid #1a1a18" : "1px solid #d4d4c8", borderRadius: "4px", background: a ? "#1a1a18" : "transparent", color: a ? "#fafaf8" : "#6b6b60", cursor: "pointer" }),
    tab: (a, c) => ({ fontFamily: mono, fontSize: "0.72rem", padding: "0.45rem 1rem", border: "none", borderRadius: "5px 5px 0 0", background: a ? c : "#e8e8e0", color: a ? "#fff" : "#6b6b60", cursor: "pointer" }),
    card: (c) => ({ border: `2px solid ${c}`, borderRadius: "0 6px 6px 6px", padding: "1.25rem", background: "#fff" }),
    subj: { fontFamily: mono, fontSize: "0.8rem", color: "#6b6b60", marginBottom: "0.75rem", padding: "0.4rem 0.6rem", background: "#f5f5ef", borderRadius: "4px" },
    body: { fontFamily: font, fontSize: "0.92rem", lineHeight: 1.7, whiteSpace: "pre-wrap", minHeight: "100px", outline: "none", padding: "0.5rem", borderRadius: "4px", border: "1px solid transparent" },
    spinner: { width: 18, height: 18, border: "2px solid #d4d4c8", borderTopColor: "#1a1a18", borderRadius: "50%", animation: "spin 0.8s linear infinite" },
  };

  return (
    <div style={s.shell}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } } [contenteditable]:focus { border-color: #b0b0a0 !important; }`}</style>

      <div style={s.header}>
        <h1 style={s.title}>Cold Outreach Writer</h1>
        <div style={s.subtitle}>CV → JD → 3 tailored email variants</div>
      </div>

      {/* API KEY */}
      <div style={s.section}>
        <span style={s.label}>Anthropic API Key (stored in browser only)</span>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <input
            style={{ ...s.input, flex: 1 }}
            type={keyVisible ? "text" : "password"}
            placeholder="sk-ant-..."
            value={apiKey}
            onChange={(e) => saveApiKey(e.target.value)}
          />
          <button style={s.btn("#e8e8e0", "#1a1a18")} onClick={() => setKeyVisible(!keyVisible)}>
            {keyVisible ? "Hide" : "Show"}
          </button>
        </div>
        <div style={{ fontSize: "0.72rem", color: "#8b8b80", marginTop: "0.35rem", fontFamily: mono }}>
          Your key never leaves your browser. Get one at console.anthropic.com
        </div>
      </div>

      {/* CV */}
      <div style={s.section}>
        <span style={s.label}>Your CV (stored locally for reuse)</span>
        {cvLoading ? (
          <div style={s.row}>Processing CV…</div>
        ) : cv ? (
          <div style={s.row}>
            <div style={s.dot(true)} />
            <span style={{ fontSize: "0.85rem", flex: 1 }}>CV loaded — {cv.length.toLocaleString()} chars</span>
            <button style={s.btn("#b91c1c", "#fff")} onClick={clearCv}>Remove</button>
          </div>
        ) : (
          <div style={s.row}>
            <div style={s.dot(false)} />
            <span style={{ fontSize: "0.85rem", flex: 1, color: "#6b6b60" }}>No CV uploaded yet</span>
            <label style={{ ...s.btn(), cursor: "pointer" }}>
              Upload CV
              <input type="file" accept=".pdf,.txt,.doc,.docx,.md" hidden onChange={handleCvUpload} />
            </label>
          </div>
        )}
      </div>

      {/* JD */}
      <div style={s.section}>
        <span style={s.label}>Job Description</span>
        <div style={{ display: "flex", gap: "0.35rem", marginBottom: "0.6rem" }}>
          {[["paste", "Paste Text"], ["file", "Upload File"], ["url", "From URL"]].map(([k, l]) => (
            <button key={k} style={s.modeTab(jdMode === k)} onClick={() => setJdMode(k)}>{l}</button>
          ))}
        </div>
        {jdMode === "paste" && (
          <textarea style={s.textarea} placeholder="Paste the job description here…" value={jdText} onChange={(e) => setJdText(e.target.value)} />
        )}
        {jdMode === "file" && (
          <div style={{ ...s.row, justifyContent: "center" }}>
            <label style={{ ...s.btn(), cursor: "pointer", padding: "0.6rem 1.2rem" }}>
              {jdFile ? `✓ ${jdFile.name}` : "Choose File"}
              <input type="file" accept=".pdf,.txt,.doc,.docx,.md" hidden onChange={(e) => setJdFile(e.target.files?.[0] || null)} />
            </label>
          </div>
        )}
        {jdMode === "url" && (
          <input style={s.input} type="url" placeholder="https://careers.example.com/job/…" value={jdUrl} onChange={(e) => setJdUrl(e.target.value)} />
        )}
      </div>

      {/* GENERATE */}
      <div style={{ marginBottom: "1.5rem" }}>
        <button
          style={{ ...s.btn(), padding: "0.65rem 1.8rem", fontSize: "0.82rem", opacity: generating ? 0.6 : 1 }}
          onClick={generate}
          disabled={generating}
        >
          {generating ? "Generating…" : "Generate Email Variants"}
        </button>
      </div>

      {generating && (
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", padding: "1.5rem", border: "1px solid #d4d4c8", borderRadius: "6px", background: "#fff", marginBottom: "1.5rem" }}>
          <div style={s.spinner} />
          <span style={{ fontFamily: mono, fontSize: "0.82rem", color: "#6b6b60" }}>{genProgress}</span>
        </div>
      )}

      {/* RESULTS */}
      {variants.length > 0 && !generating && (
        <div style={s.section}>
          <span style={s.label}>Your Drafts — click to edit, then copy</span>
          <div style={{ display: "flex", gap: "0.25rem", marginBottom: "0.25rem" }}>
            {TONES.map((t, i) => (
              <button key={t.key} style={s.tab(activeVariant === i, t.color)} onClick={() => setActiveVariant(i)}>
                {t.emoji} {t.label}
              </button>
            ))}
          </div>
          <div style={s.card(TONES[activeVariant].color)}>
            {currentSubject && (
              <div style={s.subj}><strong>Subject:</strong> {currentSubject}</div>
            )}
            <div
              contentEditable
              suppressContentEditableWarning
              style={s.body}
              onBlur={(e) => setEditedVariants((p) => ({ ...p, [activeVariant]: e.currentTarget.innerText }))}
              dangerouslySetInnerHTML={{ __html: currentBody.replace(/\n/g, "<br/>") }}
            />
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem", justifyContent: "flex-end" }}>
              <button style={s.btn("#2d6a30", "#fff")} onClick={copyEmail}>
                {copied ? "✓ Copied!" : "Copy to Clipboard"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
