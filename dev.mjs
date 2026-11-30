import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import detectHandler, { resolveConfig } from './api/detect.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');

const startup = resolveConfig();
if (startup.localInfo.filesLoaded.length > 0) {
  console.log('Loaded env file(s):', startup.localInfo.filesLoaded.join(', '));
  console.log('Detected env keys:', startup.localInfo.keysFound.join(', ') || '(none)');
} else {
  console.log('No .env file found. Searched:', startup.localInfo.searchedDirs.join(', '));
}
console.log(
  'Config status:',
  startup.modelUrl && startup.apiKey
    ? `READY (Target: ${startup.targetClass})`
    : `MISSING ->${!startup.modelUrl ? ' ULTRALYTICS_MODEL_URL' : ''}${!startup.apiKey ? ' ULTRALYTICS_API_KEY' : ''}`
);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
  };

  const pathname = new URL(req.url || '/', 'http://localhost').pathname;

  if (pathname === '/api/detect') {
    if (req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      req.body = Buffer.concat(chunks).toString('utf8');
    }
    return detectHandler(req, res);
  }

  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(publicDir, relative);
  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.statusCode = 404;
    return res.end('Not found');
  }

  const ext = path.extname(filePath).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  fs.createReadStream(filePath).pipe(res);
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`Princess Detector running at http://localhost:${port}`);
});