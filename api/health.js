function readEnv(keys) {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    return res.status(405).json({ detail: 'Method not allowed.' });
  }

  const modelUrl = readEnv([
    'ULTRALYTICS_MODEL_URL',
    'ULTRA_MODEL_URL',
    'ultralytics-model-url',
    'ultralytice-model-url',
  ]);
  const apiKey = readEnv([
    'ULTRALYTICS_API_KEY',
    'ULTRA_API_KEY',
    'ultralytics-api-key',
  ]);
  const targetClass = readEnv(['TARGET_CLASS']) || 'Princess';
  const configured = Boolean(modelUrl && apiKey);

  return res.status(200).json({
    ok: true,
    configured,
    target_class: targetClass,
    message: configured
      ? `Ultralytics endpoint configured · ${targetClass}`
      : 'Set ULTRALYTICS_MODEL_URL and ULTRALYTICS_API_KEY in Vercel Environment Variables and redeploy.',
  });
}