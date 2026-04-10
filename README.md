# Cold Outreach Writer

A personal tool that generates tailored cold outreach emails to recruiting managers. Upload your CV once, paste any job description, and get 3 email variants (Formal, Warm, Bold) — each with an auto-generated subject line.

## Setup

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

## Usage

1. Enter your Anthropic API key (stored in browser localStorage only — never sent to any server besides Anthropic's API)
2. Upload your CV (PDF or text) — stored locally for reuse
3. Add a job description via paste, file upload, or URL
4. Click **Generate Email Variants**
5. Edit any draft inline, then copy to clipboard

## Deploy to Vercel

```bash
npm i -g vercel
vercel
```

That's it. Vercel auto-detects Vite projects.

## Notes

- **No backend needed** — API calls go directly from the browser to Anthropic
- **Nothing is stored server-side** — your API key and CV live in your browser's localStorage
- Each generation makes ~6 API calls (3 emails + 3 subject lines) using Claude Sonnet, costing roughly $0.02–0.05
