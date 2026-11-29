import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeDetections } from './detections.mjs';

test('normalizes Ultralytics pixel boxes using model dimensions and filters target class', () => {
  const detections = normalizeDetections([
    { name: 'princess', confidence: 0.9, box: { x1: 100, y1: 50, x2: 300, y2: 250 } },
    { name: 'person', confidence: 0.99, box: { x1: 1, y1: 1, x2: 10, y2: 10 } },
  ], { targetClass: 'Princess', confidence: 0.25, imageWidth: 1000, imageHeight: 500 });

  assert.deepEqual(detections, [
    { class_name: 'princess', confidence: 0.9, box: [0.1, 0.1, 0.3, 0.5] },
  ]);
});

test('preserves normalized boxes and rejects pixel boxes without dimensions', () => {
  const options = { targetClass: 'princess', confidence: 0.25, imageWidth: 0, imageHeight: 0 };
  assert.deepEqual(
    normalizeDetections([{ name: 'princess', confidence: 0.8, box: [0.1, 0.2, 0.7, 0.9] }], options),
    [{ class_name: 'princess', confidence: 0.8, box: [0.1, 0.2, 0.7, 0.9] }],
  );
  assert.equal(
    normalizeDetections([{ name: 'princess', confidence: 0.8, box: { x1: 10, y1: 10, x2: 30, y2: 30 } }], options),
    null,
  );
});
