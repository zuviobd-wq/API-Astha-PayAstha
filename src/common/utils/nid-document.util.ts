import { BadRequestException } from '@nestjs/common';
import type {
  UploadedNidDocuments,
  UploadedNidImage,
} from '../interceptors/nid-document-upload.interceptor.js';

type NidImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

interface StoredNidDocuments {
  nidFrontImage?: Buffer;
  nidFrontImageMimeType?: NidImageMimeType;
  nidBackImage?: Buffer;
  nidBackImageMimeType?: NidImageMimeType;
}

function validateNidImage(file: UploadedNidImage): NidImageMimeType {
  const { buffer, mimetype: mimeType } = file;
  const isJpeg =
    mimeType === 'image/jpeg' &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isPng =
    mimeType === 'image/png' &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  const isWebp =
    mimeType === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';

  if (!isJpeg && !isPng && !isWebp) {
    throw new BadRequestException('The uploaded NID file is not a valid image.');
  }

  if (isJpeg) return 'image/jpeg';
  if (isPng) return 'image/png';
  return 'image/webp';
}

export function parseNidDocuments(
  files?: UploadedNidDocuments,
): StoredNidDocuments {
  const result: StoredNidDocuments = {};
  const frontImage = files?.nidFrontImage?.[0];
  const backImage = files?.nidBackImage?.[0];

  if (frontImage) {
    result.nidFrontImage = frontImage.buffer;
    result.nidFrontImageMimeType = validateNidImage(frontImage);
  }

  if (backImage) {
    result.nidBackImage = backImage.buffer;
    result.nidBackImageMimeType = validateNidImage(backImage);
  }

  return result;
}
