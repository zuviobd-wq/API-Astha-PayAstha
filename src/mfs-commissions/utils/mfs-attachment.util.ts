export interface TransactionMessageFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
}

const PNG_MAGIC_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/**
 * Validates that an uploaded transaction message attachment matches JPEG, PNG, or WEBP magic bytes.
 */
export function isValidTransactionMessageImage(
  file: TransactionMessageFile,
): boolean {
  const { buffer, mimetype } = file;
  return (
    (mimetype === 'image/jpeg' &&
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff) ||
    (mimetype === 'image/png' &&
      buffer.subarray(0, 8).equals(PNG_MAGIC_BYTES)) ||
    (mimetype === 'image/webp' &&
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP')
  );
}
