import { BadRequestException } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';

const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface UploadedNidImage {
  buffer: Buffer;
  mimetype: string;
}

export interface UploadedNidDocuments {
  nidFrontImage?: UploadedNidImage[];
  nidBackImage?: UploadedNidImage[];
}

export enum NidDocumentSide {
  FRONT = 'front',
  BACK = 'back',
}

export const NidDocumentUploadInterceptor = FileFieldsInterceptor(
  [
    { name: 'nidFrontImage', maxCount: 1 },
    { name: 'nidBackImage', maxCount: 1 },
  ],
  {
    limits: {
      fileSize: 5 * 1024 * 1024,
      files: 2,
      fieldSize: 10 * 1024,
      fields: 30,
      parts: 32,
    },
    fileFilter: (_request, file, callback) => {
      if (!allowedMimeTypes.has(file.mimetype)) {
        callback(
          new BadRequestException('NID images must be PNG, JPG, or WEBP.'),
          false,
        );
        return;
      }
      callback(null, true);
    },
  },
);
