// Pop Up local server
//   node server.js  →  http://localhost:5173
// Serves the app and the same API routes Vercel runs (api/_core.js).
// Keys go in a .env file, see SETUP.md.
const http = require("http");
const fs = require("fs");
const path = require("path");

// ── tiny .env loader ──
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch (_) { /* no .env yet */ }

const { handle, snapOn, toPopUp, preview, privateIp, TM_KEY } = require("./api/_core");
const PORT = process.env.PORT || 5173;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".md": "text/plain" };

const server = http.createServer(async (req, res) => {
  if (await handle(req, res)) return;
  const url = new URL(req.url, "http://localhost");
  const rel = decodeURIComponent(url.pathname);
  // never serve dotfiles (.env and other hidden files), the server code or setup notes
  if (rel.split("/").some((s) => s.startsWith(".")) || /^\/(server\.js|api\/|SETUP\.md|supabase\/)/.test(rel)) { res.writeHead(404); return res.end(); }
  const file = path.join(__dirname, rel === "/" ? "index.html" : path.normalize(rel));
  if (!file.startsWith(__dirname)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});
if (require.main === module) server.listen(PORT, "0.0.0.0", () => {
  console.log(`Pop Up running → http://localhost:${PORT}`);
  console.log(TM_KEY ? "Ticketmaster: on" : "Ticketmaster: off (add TICKETMASTER_API_KEY to .env)");
  console.log(snapOn() ? "Snapchat sign-in: on" : "Snapchat sign-in: off (add SNAP_CLIENT_ID and SNAP_CLIENT_SECRET to .env)");
});

module.exports = { toPopUp, preview, privateIp };
