import { describe, it, expect } from 'vitest';
import worker from '../src/index.js';

describe('szkielet', () => {
  it('odpowiada na /api/zdrowie', async () => {
    const res = await worker.fetch(new Request('https://pomysly.bekapeka.org/api/zdrowie'), { ASSETS: { fetch: () => new Response('') } });
    expect(await res.json()).toEqual({ ok: true });
  });
});
