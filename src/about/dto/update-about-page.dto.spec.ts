import 'reflect-metadata';
import { validateSync } from 'class-validator';
import { UpdateAboutPageDto } from './update-about-page.dto.js';

describe('UpdateAboutPageDto href validation', () => {
  it.each(['/register', 'https://example.com/help'])(
    'accepts safe link %s',
    (href) => {
      const dto = Object.assign(new UpdateAboutPageDto(), {
        heroPrimaryCtaHref: href,
      });
      const error = validateSync(dto).find(
        (item) => item.property === 'heroPrimaryCtaHref',
      );

      expect(error?.constraints?.matches).toBeUndefined();
    },
  );

  it.each(['//attacker.example', '/\\attacker.example', 'javascript:alert(1)'])(
    'rejects unsafe link %s',
    (href) => {
      const dto = Object.assign(new UpdateAboutPageDto(), {
        heroPrimaryCtaHref: href,
      });
      const error = validateSync(dto).find(
        (item) => item.property === 'heroPrimaryCtaHref',
      );

      expect(error?.constraints?.matches).toBeDefined();
    },
  );
});
