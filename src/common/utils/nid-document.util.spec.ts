import { BadRequestException } from '@nestjs/common';
import { parseNidDocuments } from './nid-document.util.js';

describe('parseNidDocuments', () => {
  it('allows both NID images to be omitted', () => {
    expect(parseNidDocuments()).toEqual({});
  });

  it('accepts a correctly signed optional PNG image', () => {
    const image = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);

    expect(
      parseNidDocuments({
        nidFrontImage: [{ buffer: image, mimetype: 'image/png' }],
      }),
    ).toEqual({
      nidFrontImage: image,
      nidFrontImageMimeType: 'image/png',
    });
  });

  it('rejects file content that does not match an allowed image type', () => {
    expect(() =>
      parseNidDocuments({
        nidFrontImage: [
          { buffer: Buffer.from('not an image'), mimetype: 'image/png' },
        ],
      }),
    ).toThrow(BadRequestException);
  });
});
