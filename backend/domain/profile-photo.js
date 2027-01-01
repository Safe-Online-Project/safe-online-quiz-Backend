const MAX_PROFILE_PHOTO_BYTES = 512 * 1024;
const PHOTO_SIGNATURES = {
  'image/png': (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/jpeg': (buffer) => buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255,
  'image/webp': (buffer) => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
};

function decodeProfilePhoto(value) {
  const match = typeof value === 'string'
    ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
    : null;
  if (!match) {
    const error = new Error('Choose a valid PNG, JPEG, or WebP profile photo.');
    error.status = 400;
    throw error;
  }

  const [, mimeType, encoded] = match;
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.length > MAX_PROFILE_PHOTO_BYTES || buffer.toString('base64') !== encoded ||
      !PHOTO_SIGNATURES[mimeType](buffer)) {
    const error = new Error('The profile photo is invalid or exceeds 512 KB.');
    error.status = 400;
    throw error;
  }
  return { mimeType, encoded };
}

function encodeProfilePhoto(photo) {
  return `data:${photo.mimeType};base64,${photo.encoded}`;
}

module.exports = { decodeProfilePhoto, encodeProfilePhoto };
