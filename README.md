# Adeptly 180

Calm black-and-white home page with two apps:

- **OTDF** – a Google Docs–style rich-text editor (fonts, sizes, colors, lists, tables, images, links…), autosaved on the server, with a list of all your past documents.
- **OPDF** – a Google Slides–style editor (text boxes, shapes, images, backgrounds, reordering) with a full-screen **Present** mode.
- **ADEPTCODE** – a web playground with HTML / CSS / JS tabs. **Run** (or Ctrl+Enter) renders the page live in the **Code Output** window — split view by default, with a fullscreen toggle — and streams console output and errors (with line numbers) back into it. **Find error** syntax-checks the JS tab without running anything. Code files save, list, and collaborate exactly like documents and presentations.

Note on ADEPTCODE execution: running code happens entirely in your browser. It requires the deployment to allow inline scripts — local development (`npm run dev`) has no CSP and everything works; the strict CSP in `vercel.json` blocks execution, in which case the editor says so in the output pane while editing/saving/collaboration keep working.

Both support **live collaboration**: press **Invite**, enter your friend's name and email, and the server emails them a join link through [EmailJS](https://www.emailjs.com/) (the dialog also shows a copyable link as a fallback). Once they accept, you both edit the same document and see each other's changes live. Everything is stored and served from the server (Vercel serverless functions in `api/`, logic in `lib/`).

Every document also has **Delete** (owner only, removes it for everyone) and **🔗 Public view** (owner only) — the latter generates a link anyone can open at `/view?id=…` to see a read-only copy without an account: documents render as clean pages, presentations as a click/arrow-key slideshow, and code files as read-only code blocks.

Accounts: sign up once with your name, email, and a password — your documents belong to your account, so logging back in (on any device) brings everything back. Passwords are stored salted and hashed (scrypt) and never leave the server; the browser keeps only a session token.

Collaboration notes: Vercel has no WebSockets, so clients sync over HTTP every ~2 s (`POST /api/docs/:id/sync`, which carries the live presence heartbeat and returns the doc when it changed). Online collaborators show a green dot, and you can see "… is typing" while someone edits. Documents are last-write-wins; slides are merged per slide, so editing different slides at the same time never conflicts.

Editing notes: in **OPDF**, click a text box once to select it, then click again (or double-click, or just start typing / press Enter) to edit — new text boxes open for editing immediately. In **OTDF**, clicking a link opens a small popup to open, copy, or remove it (Ctrl/Cmd-click opens it directly). Document lists are grouped into **Owned by me** and **Shared with me**, with labels on every card.

## Deploy on Vercel

1. Import the repo in Vercel (no build step needed).
2. Add an Upstash Redis database from the Vercel Marketplace (sets `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`). Without it a temporary file store is used, which is **not** durable on Vercel.
3. Add the environment variables from `.env.example`: `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` (never commit the private key). In EmailJS → Account → Security, enable calls from non-browser (server) environments.
4. The EmailJS template receives: `to_name`, `to_email`, `from_name`, `doc_title`, `doc_type`, `link`, `message`.

## Local development

```
npm run dev   # http://localhost:3000
npm test
```
