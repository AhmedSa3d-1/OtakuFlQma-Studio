import assert from 'node:assert/strict';
import test from 'node:test';
import { computeCrc32, createZipBlob, createZipUint8Array } from './zipBuilder';

test('computeCrc32 matches standard IEEE 802.3 CRC32 for known ASCII vector', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(bytes), 0xcbf43926);
});

test('createZipUint8Array builds valid ZIP STORE headers, UTF-8 Arabic filenames, and EOCD', async () => {
  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const bytes = await createZipUint8Array([
    { name: '/01-شريحة.png', data: pngHeader },
    { name: 'caption.txt', data: 'اختبار الكاروسيل ✨' },
  ]);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Local file header #1 starts at 0 with PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // UTF-8 flag bit (0x0800) + STORE method (0)
  assert.equal(view.getUint16(6, true), 0x0800);
  assert.equal(view.getUint16(8, true), 0);
  assert.equal(view.getUint32(14, true), computeCrc32(pngHeader));
  assert.equal(view.getUint32(18, true), pngHeader.length);

  // End of Central Directory (last 22 bytes) starts with PK\x05\x06 and reports 2 entries
  const eocdOffset = bytes.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);

  // Central directory starts at recorded offset with PK\x01\x02
  const centralOffset = view.getUint32(eocdOffset + 16, true);
  assert.equal(view.getUint32(centralOffset, true), 0x02014b50);

  // Leading slash should be stripped from entry filename
  const nameLen1 = view.getUint16(26, true);
  const storedName1 = new TextDecoder().decode(bytes.subarray(30, 30 + nameLen1));
  assert.equal(storedName1, '01-شريحة.png');
});

test('createZipBlob returns a non-empty Blob with application/zip MIME type', async () => {
  const blob = await createZipBlob([
    { name: 'slide.bin', data: new Blob([new Uint8Array([10, 20, 30])]) },
  ]);
  assert.equal(blob.type, 'application/zip');
  assert.ok(blob.size > 60);
});
