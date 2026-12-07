// solo-app: "Notes", a tiny but real app for one developer: a page, a JSON API, a health check, a version.
const http = require('http');
const PORT = Number(process.env.PORT) || 3000;
const APP_NAME = process.env.APP_NAME || 'Notes';
const VERSION = require('./package.json').version;
const notes = [{ id: 1, text: 'Deployed with Sentinel' }];

const page = () => `<!doctype html><meta charset="utf-8"><title>${APP_NAME}</title>
<body style="font:16px system-ui;max-width:560px;margin:40px auto;padding:0 16px">
<h1>${APP_NAME} <small style="color:#888">v${VERSION}</small></h1>
<form onsubmit="add(event)"><input id="t" placeholder="Write a note" style="padding:8px;width:70%"> <button>Add</button></form>
<ul id="l"></ul>
<script>
async function load(){const r=await fetch('/api/notes');const n=await r.json();document.getElementById('l').innerHTML=n.map(x=>'<li>'+x.text.replace(/[<>&]/g,'')+'</li>').join('')}
async function add(e){e.preventDefault();const t=document.getElementById('t');await fetch('/api/notes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:t.value})});t.value='';load()}
load()
</script></body>`;

http.createServer((req, res) => {
  const json = (c, b) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
  if (req.url === '/health') return json(200, { status: 'ok', version: VERSION });
  if (req.url === '/version') return json(200, { name: APP_NAME, version: VERSION });
  if (req.url === '/api/notes' && req.method === 'GET') return json(200, notes);
  if (req.url === '/api/notes' && req.method === 'POST') {
    let raw = ''; req.on('data', (c) => { raw += c; if (raw.length > 10000) req.destroy(); });
    return req.on('end', () => { try { const t = String(JSON.parse(raw).text || '').slice(0, 200); if (!t) throw new Error('empty'); notes.push({ id: notes.length + 1, text: t }); json(201, notes[notes.length - 1]); } catch { json(400, { error: 'text is required' }); } });
  }
  if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page()); }
  return json(404, { error: 'not found' });
}).listen(PORT, '0.0.0.0', () => console.log(`${APP_NAME} v${VERSION} on ${PORT}`));
process.on('SIGTERM', () => process.exit(0));
