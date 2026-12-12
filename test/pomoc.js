// Pomocnicze: atrapa D1 oparta na node:sqlite + środowisko testowe.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { obsluz } from '../src/index.js';

export function nowaBaza() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  const przygotuj = (sql) => {
    let args = [];
    const s = {
      bind: (...a) => { args = a; return s; },
      run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
    };
    return s;
  };
  return { db, prepare: przygotuj, batch: async (lista) => { const w = []; for (const s of lista) w.push(await s.run()); return w; } };
}

export function noweSrodowisko() {
  return {
    DB: nowaBaza(), ADMIN_PASSWORD: 'haslo-testowe', IP_SALT: 'sol-testowa', TURNSTILE_SECRET: 'x', TURNSTILE_SITE_KEY: 'klucz',
    ASSETS: { fetch: async () => new Response('statyczne') },
  };
}

export const zaleznosciTestowe = { weryfikujTurnstile: async (token) => token === 'dobry' };

export function zadaj(env, sciezka, { metoda = 'GET', cialo, ip = '1.2.3.4', ciastko, naglowki = {} } = {}) {
  const h = { 'CF-Connecting-IP': ip, ...naglowki };
  if (cialo !== undefined) h['Content-Type'] = 'application/json';
  if (ciastko) h.Cookie = ciastko;
  return obsluz(new Request('https://pomysly.bekapeka.org' + sciezka, {
    method: metoda, headers: h, body: cialo !== undefined ? (typeof cialo === 'string' ? cialo : JSON.stringify(cialo)) : undefined,
  }), env, zaleznosciTestowe);
}

export const poprawnyPomysl = (nad = {}) => ({
  tytul: 'Zegar z kodem Morse’a', opis: 'Zegar na stronie, który pokazuje godzinę alfabetem Morse’a.',
  kategoria: 'Retro', podpis: 'Ola', turnstile: 'dobry', ...nad,
});

export async function zaloguj(env) {
  const res = await zadaj(env, '/api/admin/logowanie', { metoda: 'POST', cialo: { haslo: env.ADMIN_PASSWORD } });
  return res.headers.get('Set-Cookie').split(';')[0];
}
