const test = require('node:test');
const assert = require('node:assert/strict');
const { decodeProfilePhoto, encodeProfilePhoto } = require('../domain/profile-photo');

function dataUrl(mimeType, bytes) {
  return `data:${mimeType};base64,${bytes.toString('base64')}`;
}

test('profile photos accept supported image signatures and round-trip data URLs', () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const jpeg = Buffer.from([255, 216, 255]);
  const webp = Buffer.from('RIFF0000WEBP', 'ascii');

  for (const [mimeType, bytes] of [
    ['image/png', png],
    ['image/jpeg', jpeg],
    ['image/webp', webp]
  ]) {
    const photo = decodeProfilePhoto(dataUrl(mimeType, bytes));
    assert.equal(photo.mimeType, mimeType);
    assert.equal(encodeProfilePhoto(photo), dataUrl(mimeType, bytes));
  }
});

test('profile photos reject unsupported types, mismatched signatures, and oversized files', () => {
  assert.throws(() => decodeProfilePhoto('data:image/svg+xml;base64,PHN2Zz4='), { status: 400 });
  assert.throws(() => decodeProfilePhoto(dataUrl('image/png', Buffer.from('not a PNG'))), { status: 400 });

  const oversized = Buffer.alloc(512 * 1024 + 1);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(oversized);
  assert.throws(() => decodeProfilePhoto(dataUrl('image/png', oversized)), { status: 400 });
});
