import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeDetections } from './detections.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');
const publicDir = path.resolve(__dirname, '../public');

const app = express();
const port = Number(process.env.PORT || 8000);

const modelUrl = (
  process.env.ULTRALYTICS_MODEL_URL ||
  process.env['ultralytics-model-url'] ||
  ''
).trim();
const apiKey = (
  process.env.ULTRALYTICS_API_KEY ||
  process.env['ultralytics-api-key'] ||
  ''
).trim();
const targetClass = (process.env.TARGET_CLASS || 'Princess').trim();
const defaultConfidence = Number(process.env.MIN_CONFIDENCE || 0.25);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  return next();
});

app.use(express.json({ limit: '15mb' }));
app.use(express.static(distDir));
app.use(express.static(publicDir));

function handleHealth(_req, res) {
  const configured = Boolean(modelUrl && apiKey);
  res.json({
    ok: true,
    configured,
    target_class: targetClass,
    message: configured
      ? undefined
      : 'Set ULTRALYTICS_MODEL_URL and ULTRALYTICS_API_KEY in Vercel Environment Variables.',
  });
}

async function handlePredict(req, res) {
  if (!modelUrl || !apiKey) {
    return res.status(503).json({
      detail: 'Ultralytics endpoint is not configured on the server.',
    });
  }

  const confidence = Number(req.body?.confidence ?? defaultConfidence);
  const imageWidth = Number(req.body?.image_width ?? req.body?.imageWidth ?? 0);
  const imageHeight = Number(req.body?.image_height ?? req.body?.imageHeight ?? 0);
  const requestedClass = String(req.body?.target_class ?? req.body?.targetClass ?? targetClass);

  try {
    let upstreamRes;

    if (req.file?.buffer) {
      const formData = new FormData();
      const blob = new Blob([req.file.buffer], {
        type: req.file.mimetype || 'image/jpeg',
      });
      formData.append('file', blob, req.file.originalname || 'image.jpg');
      formData.append('imgsz', '640');
      formData.append('conf', String(Number.isFinite(confidence) ? confidence : 0.25));

      upstreamRes = await fetch(modelUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: formData,
      });
    } else if (req.body?.results) {
      const detections = normalizeDetections(req.body.results, {
        targetClass: requestedClass,
        confidence: Number.isFinite(confidence) ? confidence : 0.25,
        imageWidth,
        imageHeight,
      });
      if (detections === null) {
        return res.status(400).json({
          detail: 'Valid imageWidth and imageHeight are required for pixel bounding boxes.',
        });
      }
      return res.json({ detections, count: detections.length });
    } else {
      return res.status(400).json({
        detail: 'No image file was uploaded in field "file".',
      });
    }

    if (!upstreamRes.ok) {
      const errText = await upstreamRes.text();
      return res.status(upstreamRes.status).json({
        detail: `Ultralytics API error (${upstreamRes.status}): ${errText.slice(0, 300)}`,
      });
    }

    const payload = await upstreamRes.json();
    const rawResults = Array.isArray(payload)
      ? payload
      : payload.results ?? payload.detections ?? payload.predictions ?? payload.data ?? [];

    const detections = normalizeDetections(rawResults, {
      targetClass: requestedClass,
      confidence: Number.isFinite(confidence) ? confidence : 0.25,
      imageWidth: Number(payload.imageWidth ?? payload.width ?? imageWidth),
      imageHeight: Number(payload.imageHeight ?? payload.height ?? imageHeight),
    });

    if (detections === null) {
      return res.status(400).json({
        detail: 'Valid image_width and image_height are required for pixel bounding boxes.',
      });
    }

    return res.json({
      detections,
      count: detections.length,
    });
  } catch (err) {
    return res.status(502).json({
      detail: err instanceof Error ? err.message : 'Failed to reach Ultralytics endpoint.',
    });
  }
}

app.get(['/health', '/api/health'], handleHealth);
app.post(['/predict', '/api/predict', '/api/detect'], upload.single('file'), handlePredict);

app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Server listening on port ${port}`);
  });
}

export default app;