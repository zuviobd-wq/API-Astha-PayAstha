import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ABOUT_PAGE_CONTENT } from './about-defaults.js';
import { AboutService } from './about.service.js';

describe('AboutService', () => {
  const actor = { id: 1, roleName: 'ADMIN', email: 'admin@sky.com' } as never;
  const meta = { ipAddress: '127.0.0.1', userAgent: 'vitest' };

  function makeRepo(initialRow: Record<string, unknown> | null = null) {
    let row = initialRow;
    return {
      findOne: vi.fn(async () => row),
      create: vi.fn((data: Record<string, unknown>) => ({ id: 1, ...data })),
      save: vi.fn(async (data: Record<string, unknown>) => {
        row = { id: 1, ...data };
        return row;
      }),
    };
  }

  it('seeds and returns default content when public about record is empty', async () => {
    const repo = makeRepo(null);
    const audit = { record: vi.fn(async () => undefined) };
    const service = new AboutService(repo as never, audit as never);

    const result = await service.getPublicAbout();

    expect(repo.create).toHaveBeenCalledOnce();
    expect(repo.save).toHaveBeenCalledOnce();
    expect(result.heroBadge).toBe(DEFAULT_ABOUT_PAGE_CONTENT.heroBadge);
    expect(result.stats).toHaveLength(4);
    expect(result.pillars).toHaveLength(4);
    expect(result.workflowSteps).toHaveLength(4);
  });

  it('falls back safely to default content if database query fails on public read', async () => {
    const repo = {
      findOne: vi.fn(async () => {
        throw new Error('relation "about_pages" does not exist');
      }),
      create: vi.fn(),
      save: vi.fn(),
    };
    const audit = { record: vi.fn() };
    const service = new AboutService(repo as never, audit as never);

    const result = await service.getPublicAbout();

    expect(result.id).toBe(0);
    expect(result.slug).toBe('about');
    expect(result.heroTitleHighlight).toBe(DEFAULT_ABOUT_PAGE_CONTENT.heroTitleHighlight);
  });

  it('updates about content cleanly and records audit log', async () => {
    const repo = makeRepo({ id: 1, slug: 'about', ...DEFAULT_ABOUT_PAGE_CONTENT });
    const audit = { record: vi.fn(async () => undefined) };
    const service = new AboutService(repo as never, audit as never);

    const payload = {
      ...DEFAULT_ABOUT_PAGE_CONTENT,
      heroBadge: '  Trusted Financial Platform  ',
      heroTitleLead: 'Built for modern',
      heroTitleHighlight: 'digital payouts',
      heroTitleEnd: 'across Bangladesh.',
      ledgerBalanceAmount: 120500,
    };

    const updated = await service.updateAdminAbout(actor, payload, meta);

    expect(updated.heroBadge).toBe('Trusted Financial Platform');
    expect(updated.ledgerBalanceAmount).toBe(120500);
    expect(updated.updatedById).toBe(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 1,
        action: 'ABOUT_PAGE_UPDATED',
        module: 'about',
      }),
    );
  });

  it('resets about content to defaults and records audit log', async () => {
    const repo = makeRepo({
      id: 1,
      slug: 'about',
      ...DEFAULT_ABOUT_PAGE_CONTENT,
      heroBadge: 'Custom Badge',
    });
    const audit = { record: vi.fn(async () => undefined) };
    const service = new AboutService(repo as never, audit as never);

    const reset = await service.resetAdminAbout(actor, meta);

    expect(reset.heroBadge).toBe(DEFAULT_ABOUT_PAGE_CONTENT.heroBadge);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 1,
        action: 'ABOUT_PAGE_RESET',
        module: 'about',
      }),
    );
  });
});
