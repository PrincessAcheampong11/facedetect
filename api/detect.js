import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

const SYSTEM_KEY_PREFIXES = [
  'npm_',
  'vercel_',
  'node_',
  'git_',
  'github_',
  'vscode_',
  'windows',
  'program',
  'system',
  'common',
  'allusers',
  'appdata',
  'localappdata',
  'onedrive',
  'processor',
  'computername',
  'logonserver',
  'comspec',
  'windir',
  'psmodule',
  'chocolatey',
];

function readTextFileSmart(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString('utf16le');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1];
      swapped[i - 1] = buf[i];
    }
    return swapped.toString('utf16le');
  }
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

function parseEnvLine(line) {
  const cleaned = line.replace(/[\uFEFF\u0000]/g, '').trim();
  if (!cleaned || cleaned.startsWith('#')) return null;

  const withoutExport = cleaned.replace(/^export\s+/i, '').trim();
  const eqIndex = withoutExport.indexOf('=');

  let rawKey = '';
  let rawVal = '';

  if (eqIndex > 0) {
    rawKey = withoutExport.slice(0, eqIndex).trim();
    rawVal = withoutExport.slice(eqIndex + 1).trim();
  } else {
    const colonMatch = withoutExport.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.+)$/);
    if (!colonMatch) return null;
    rawKey = colonMatch[1].trim();
    rawVal = colonMatch[2].trim();
  }

  if (!rawKey) return null;

  if (
    (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
    (rawVal.startsWith("'") && rawVal.endsWith("'"))
  ) {
    rawVal = rawVal.slice(1, -1).trim();
  }

  return { key: rawKey, val: rawVal };
}

export function loadLocalEnv() {
  if (process.env.VERCEL) {
    return { filesLoaded: [], keysFound: [], searchedDirs: [] };
  }

  const dirs = Array.from(
    new Set([
      projectRoot,
      process.cwd(),
      path.join(projectRoot, 'api'),
      path.join(projectRoot, 'public'),
    ])
  );

  const fileNames = [
    '.env.txt',
    'env.txt',
    'env',
    '.env',
    '.env.development',
    '.env.production',
    '.env.local',
    '.env.development.local',
  ];

  const filesLoaded = [];
  const keysFound = new Set();

  for (const dir of dirs) {
    for (const fileName of fileNames) {
      const fullPath = path.join(dir, fileName);
      try {
        if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) continue;
        const text = readTextFileSmart(fullPath);
        let parsedAny = false;

        for (const line of text.split(/\r?\n/)) {
          const entry = parseEnvLine(line);
          if (!entry) continue;
          process.env[entry.key] = entry.val;
          keysFound.add(entry.key);
          parsedAny = true;
        }

        if (parsedAny || fs.statSync(fullPath).size >= 0) {
          filesLoaded.push(fullPath);
        }
      } catch {
        // Ignore unreadable paths
      }
    }
  }

  return {
    filesLoaded,
    keysFound: Array.from(keysFound),
    searchedDirs: dirs,
  };
}

function compactKey(key) {
  return String(key || '')
    .replace(/[\uFEFF\u0000]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function isSystemKey(key) {
  const lower = String(key || '').toLowerCase();
  return SYSTEM_KEY_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function readExactEnv(names) {
  const entries = Object.entries(process.env);
  for (const name of names) {
    const target = compactKey(name);
    for (const [key, val] of entries) {
      if (compactKey(key) === target && typeof val === 'string' && val.trim()) {
        return val.trim();
      }
    }
  }
  return '';
}

function readFuzzyEnv(type) {
  for (const [key, val] of Object.entries(process.env)) {
    if (isSystemKey(key) || typeof val !== 'string' || !val.trim()) continue;
    const norm = compactKey(key);
    const trimmed = val.trim();

    if (type === 'url') {
      const looksLikeUrl = /^https?:\/\//i.test(trimmed);
      const matchesName =
        (norm.includes('ultralytic') || norm.includes('yolo') || norm.includes('model') || norm.includes('predict')) &&
        (norm.includes('url') || norm.includes('endpoint') || norm.includes('uri') || norm.includes('link'));
      if (looksLikeUrl && matchesName) return trimmed;
    }

    if (type === 'key') {
      const matchesName =
        (norm.includes('ultralytic') || norm.includes('yolo') || norm.includes('model') || norm.includes('detect')) &&
        (norm.includes('key') || norm.includes('token') || norm.includes('secret'));
      if (matchesName) return trimmed;
    }
  }
  return '';
}

export function resolveConfig() {
  const localInfo = loadLocalEnv();

  const modelUrl =
    readExactEnv([
      'ULTRALYTICS_MODEL_URL',
      'EXPO_PUBLIC_ULTRALYTICS_MODEL_URL',
      'ULTRALYTICS_API_URL',
      'ULTRALYTICS_ENDPOINT',
      'ULTRALYTICS_URL',
      'ULTRA_MODEL_URL',
      'MODEL_URL',
      'MODEL_ENDPOINT',
      'PREDICT_URL',
      'API_URL',
      'ultralytice-model-url',
    ]) || readFuzzyEnv('url');

  const apiKey =
    readExactEnv([
      'ULTRALYTICS_API_KEY',
      'EXPO_PUBLIC_ULTRALYTICS_API_KEY',
      'ULTRALYTICS_KEY',
      'ULTRALYTICS_TOKEN',
      'ULTRA_API_KEY',
      'MODEL_API_KEY',
      'API_KEY',
    ]) || readFuzzyEnv('key');

  const targetClass = readExactEnv(['TARGET_CLASS', 'EXPO_PUBLIC_TARGET_CLASS']) || 'Princess';

  return { modelUrl, apiKey, targetClass, localInfo };
}

function normalizeDetections(results, { targetClass, confidence, imageWidth, imageHeight }) {
  const detections = [];
  const expectedClass = String(targetClass || '').toLowerCase();

  for (const item of Array.isArray(results) ? results : []) {
    const className = String(item?.name ?? item?.class_name ?? '');
    const score = Number(item?.confidence ?? item?.score ?? 0);

    if (
      className.toLowerCase() !== expectedClass ||
      !Number.isFinite(score) ||
      score < confidence
    ) {
      continue;
    }

    const box = item?.box ?? item?.xyxy ?? item;
    const rawCoords = Array.isArray(box)
      ? box.slice(0, 4)
      : [box?.x1, box?.y1, box?.x2, box?.y2];
    const coords = rawCoords.map(Number);

    if (coords.length !== 4 || !coords.every(Number.isFinite)) continue;

    const isNormalized = coords.every((v) => v >= 0 && v <= 1);
    if (!isNormalized && (!(imageWidth > 0) || !(imageHeight > 0))) {
      return null;
    }

    const normalized = isNormalized
      ? coords
      : [
          coords[0] / imageWidth,
          coords[1] / imageHeight,
          coords[2] / imageWidth,
          coords[3] / imageHeight,
        ];

    const clipped = normalized.map((v) => Math.max(0, Math.min(1, v)));
    if (clipped[2] <= clipped[0] || clipped[3] <= clipped[1]) continue;

    detections.push({
      class_name: className,
      confidence: score,
      box: clipped,
    });
  }

  return detections.sort((a, b) => b.confidence - a.confidence);
}

function buildUpstreamRequest(modelUrl, apiKey, blob, fileName, confidence) {
  const form = new FormData();
  form.append('file', blob, fileName);
  form.append('conf', String(confidence));
  form.append('iou', '0.45');
  form.append('imgsz', '640');

  if (/hub\.ultralytics\.com\/models\//i.test(modelUrl)) {
    form.append('model', modelUrl);
    return {
      url: 'https://predict.ultralytics.com',
      headers: { 'x-api-key': apiKey },
      body: form,
    };
  }

  if (/predict\.ultralytics\.com|api\.ultralytics\.com/i.test(modelUrl)) {
    return {
      url: modelUrl,
      headers: { 'x-api-key': apiKey },
      body: form,
    };
  }

  const clean = modelUrl.replace(/\/$/, '');
  const endpoint = /\/predict$/i.test(clean) ? clean : `${clean}/predict`;
  return {
    url: endpoint,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  };
}

function buildMissingMessage(modelUrl, apiKey, localInfo) {
  const missing = [];
  if (!modelUrl) missing.push('ULTRALYTICS_MODEL_URL');
  if (!apiKey) missing.push('ULTRALYTICS_API_KEY');

  if (process.env.VERCEL) {
    return `Missing ${missing.join(' and ')} in Vercel Environment Variables (check Production scope and Redeploy).`;
  }

  if (localInfo.filesLoaded.length === 0) {
    return `Missing ${missing.join(' and ')}. No .env file found in ${projectRoot}.`;
  }

  if (localInfo.keysFound.length === 0) {
    return `Missing ${missing.join(' and ')}. Loaded ${localInfo.filesLoaded[0]}, but it has no valid KEY=VALUE lines.`;
  }

  return `Missing ${missing.join(' and ')}. Keys found in your env file: [${localInfo.keysFound.join(', ')}].`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const { modelUrl, apiKey, targetClass, localInfo } = resolveConfig();

  if (req.method === 'GET') {
    const configured = Boolean(modelUrl && apiKey);
    return res.status(200).json({
      ok: true,
      configured,
      target_class: targetClass,
      message: configured
        ? `Ready · Detecting ${targetClass}`
        : buildMissingMessage(modelUrl, apiKey, localInfo),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ detail: 'Method not allowed.' });
  }

  if (!modelUrl || !apiKey) {
    return res.status(503).json({
      detail: buildMissingMessage(modelUrl, apiKey, localInfo),
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rawBase64 = String(body.imageBase64 || '');
    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() : rawBase64;

    if (!cleanBase64) {
      return res.status(400).json({ detail: 'No image received.' });
    }

    const mimeType = String(body.mimeType || 'image/jpeg');
    const fileName = String(body.fileName || 'photo.jpg');
    const confidence = Math.max(0.01, Math.min(0.99, Number(body.confidence) || 0.25));
    const clientW = Number(body.imageWidth) || 0;
    const clientH = Number(body.imageHeight) || 0;

    const buffer = Buffer.from(cleanBase64, 'base64');
    const blob = new Blob([buffer], { type: mimeType });
    const upstream = buildUpstreamRequest(modelUrl, apiKey, blob, fileName, confidence);

    const upstreamRes = await fetch(upstream.url, {
      method: 'POST',
      headers: upstream.headers,
      body: upstream.body,
    });

    const rawText = await upstreamRes.text();
    let payload = {};
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = { message: rawText };
    }

    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status).json({
        detail: `Ultralytics error (${upstreamRes.status}): ${
          payload?.message || payload?.detail || rawText.slice(0, 220)
        }`,
      });
    }

    const firstImage = Array.isArray(payload?.images) ? payload.images[0] : null;
    const rawResults = Array.isArray(payload)
      ? payload
      : firstImage?.results ??
        payload?.results ??
        payload?.detections ??
        payload?.predictions ??
        payload?.data ??
        [];

    const shape = Array.isArray(firstImage?.shape) ? firstImage.shape : null;
    const imageHeight = Number(shape?.[0] ?? payload?.imageHeight ?? payload?.height ?? clientH);
    const imageWidth = Number(shape?.[1] ?? payload?.imageWidth ?? payload?.width ?? clientW);

    const detections = normalizeDetections(rawResults, {
      targetClass,
      confidence,
      imageWidth,
      imageHeight,
    });

    if (detections === null) {
      return res.status(400).json({
        detail: 'Missing image dimensions for pixel bounding boxes.',
      });
    }

    return res.status(200).json({
      detections,
      count: detections.length,
      target_class: targetClass,
    });
  } catch (err) {
    return res.status(502).json({
      detail: err instanceof Error ? err.message : 'Detection request failed.',
    });
  }
}