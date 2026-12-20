import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStoryGridLayout } from './storyLayout';

test('computeStoryGridLayout stays inside 1080x1920 safe boundaries across all item counts', () => {
  const counts = [1, 2, 3, 5, 8, 12, 16];
  for (const count of counts) {
    const spec = computeStoryGridLayout({
      count,
      canvasWidth: 1080,
      canvasHeight: 1920,
      topSafeArea: 300,
      bottomSafeArea: 240,
      horizontalPadding: 64,
      layoutMode: 'auto',
    });

    assert.equal(spec.cells.length, count);
    for (const cell of spec.cells) {
      assert.ok(cell.x >= 60, `cell x (${cell.x}) out of left bound for count=${count}`);
      assert.ok(cell.x + cell.width <= 1020, `cell right edge (${cell.x + cell.width}) out of bound for count=${count}`);
      assert.ok(cell.y >= 295, `cell y (${cell.y}) out of top safe area for count=${count}`);
      assert.ok(cell.y + cell.height <= 1685, `cell bottom (${cell.y + cell.height}) out of bottom safe area for count=${count}`);
      assert.ok(cell.width > 100 && cell.height > 140, `cell too small for count=${count}`);
    }
  }
});

test('computeStoryGridLayout uses fewer columns for 1-3 items and higher density for 10-12 items', () => {
  const small = computeStoryGridLayout({
    count: 2,
    canvasWidth: 1080,
    canvasHeight: 1920,
    topSafeArea: 300,
    bottomSafeArea: 240,
    horizontalPadding: 64,
    layoutMode: 'auto',
  });
  const dense = computeStoryGridLayout({
    count: 11,
    canvasWidth: 1080,
    canvasHeight: 1920,
    topSafeArea: 300,
    bottomSafeArea: 240,
    horizontalPadding: 64,
    layoutMode: 'auto',
  });
  assert.equal(small.columns, 2);
  assert.equal(dense.columns, 4);
  assert.ok(small.cells[0].width > dense.cells[0].width);
});
