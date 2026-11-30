import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeDetections } from './detections.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '../public');

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '10mb' }));
app.use(express.static(publicDir));

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/detect', async (req, res) => {
  const {
    results = [],
    targetClass = process.env.TARGET_CLASS || 'Princess',
    confidence = Number(process.env.MIN_CONFIDENCE || 0.25),
    imageWidth = 0,
    imageHeight = 0,
  } = req.body ?? {};

  const detections = normalizeDetections(results, {
    targetClass,
    confidence,
    imageWidth,
    imageHeight,
  });

  if (detections === null) {
    return res.status(400).json({
      error: 'Valid imageWidth and imageHeight are required for pixel bounding boxes.',
    });
  }

  return res.json({ detections });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});