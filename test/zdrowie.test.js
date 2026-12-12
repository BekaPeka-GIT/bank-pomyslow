import { describe, it, expect } from 'vitest';
import { noweSrodowisko, zadaj } from './pomoc.js';

describe('szkielet', () => {
  it('odpowiada na /api/zdrowie', async () => {
    const res = await zadaj(noweSrodowisko(), '/api/zdrowie');
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
  });
});
