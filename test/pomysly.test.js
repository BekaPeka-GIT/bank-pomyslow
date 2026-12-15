import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { walidujPomysl } from '../src/index.js';
import { noweSrodowisko, zadaj, poprawnyPomysl, zaloguj } from './pomoc.js';

const zglos = (env, dane, ip) => zadaj(env, '/api/pomysly', { metoda: 'POST', cialo: dane, ip });

async function zatwierdzony(env, nad = {}) {
  const ciastko = await zaloguj(env);
  await zglos(env, poprawnyPomysl(nad), '9.9.9.9');
  const { id } = env.DB.db.prepare('SELECT MAX(id) AS id FROM pomysly').get();
  await zadaj(env, `/api/admin/pomysly/${id}/status`, { metoda: 'POST', cialo: { status: 'zatwierdzony' }, ciastko });
  return id;
}

describe('walidacja', () => {
  it('przyjmuje poprawne dane i czyści białe znaki', () => {
    const w = walidujPomysl({ ...poprawnyPomysl(), tytul: '  Dobry   tytuł  ' });
    expect(w.wartosci.tytul).toBe('Dobry tytuł');
  });
  it.each([
    ['za krótki tytuł', { tytul: 'abcd' }],
    ['za długi tytuł', { tytul: 'a'.repeat(121) }],
    ['za krótki opis', { opis: 'za krótki opis' }],
    ['za długi opis', { opis: 'a'.repeat(2001) }],
    ['kategoria spoza listy', { kategoria: 'Hakowanie' }],
    ['za długi podpis', { podpis: 'a'.repeat(41) }],
    ['znaki sterujące', { tytul: 'Tytuł\u0000ukryty' }],
    ['pola nie-tekstowe', { tytul: 12345, opis: {} }],
  ])('odrzuca: %s', (_n, zmiana) => {
    expect(walidujPomysl({ ...poprawnyPomysl(), ...zmiana }).bledy.length).toBeGreaterThan(0);
  });
  it('podpis jest opcjonalny', () => {
    expect(walidujPomysl({ ...poprawnyPomysl(), podpis: undefined }).wartosci.podpis).toBe('');
  });
  it('liczy znaki, nie jednostki UTF-16', () => {
    expect(walidujPomysl({ ...poprawnyPomysl(), tytul: '😀'.repeat(5) }).bledy).toBeUndefined();
  });
});

describe('zgłaszanie', () => {
  it('zapisuje pomysł jako oczekujący i nie pokazuje go publicznie', async () => {
    const env = noweSrodowisko();
    const res = await zglos(env, poprawnyPomysl());
    expect(res.status).toBe(201);
    expect((await res.json()).komunikat).toBe('Dziękujemy! Pomysł pojawi się po zatwierdzeniu przez moderatora.');
    expect(env.DB.db.prepare('SELECT status FROM pomysly').get().status).toBe('oczekuje');
    expect((await (await zadaj(env, '/api/pomysly')).json()).razem).toBe(0);
  });
  it.each(['Pietro', 'bart', '  BART  '])('publikuje od razu pomysł z podpisem %s', async (podpis) => {
    const env = noweSrodowisko();
    const res = await zglos(env, poprawnyPomysl({ podpis }));
    expect(res.status).toBe(201);
    expect((await res.json()).zatwierdzony).toBe(true);
    expect((await (await zadaj(env, '/api/pomysly')).json()).razem).toBe(1);
  });
  it.each(['Bartek', 'Pietro2', 'nie Bart'])('podpis %s nadal wymaga moderacji', async (podpis) => {
    const env = noweSrodowisko();
    await zglos(env, poprawnyPomysl({ podpis }));
    expect(env.DB.db.prepare('SELECT status FROM pomysly').get().status).toBe('oczekuje');
  });
  it('odrzuca zły token Turnstile (403)', async () => {
    const res = await zglos(noweSrodowisko(), poprawnyPomysl({ turnstile: 'zły' }));
    expect(res.status).toBe(403);
  });
  it('zwraca 400 dla błędnych danych i niepoprawnego JSON', async () => {
    const env = noweSrodowisko();
    expect((await zglos(env, poprawnyPomysl({ tytul: 'x' }))).status).toBe(400);
    expect((await zadaj(env, '/api/pomysly', { metoda: 'POST', cialo: '{nie json' })).status).toBe(400);
  });
  it('wymaga application/json i własnego Origin', async () => {
    const env = noweSrodowisko();
    const bezTypu = await zadaj(env, '/api/pomysly', { metoda: 'POST', naglowki: { 'Content-Type': 'text/plain' }, cialo: undefined });
    expect(bezTypu.status).toBe(415);
    const obcy = await zadaj(env, '/api/pomysly', { metoda: 'POST', cialo: poprawnyPomysl(), naglowki: { Origin: 'https://zly.example' } });
    expect(obcy.status).toBe(403);
  });
  it('limit: maks. 5 zgłoszeń na godzinę z jednego IP, inne IP nie jest blokowane', async () => {
    const env = noweSrodowisko();
    for (let i = 0; i < 5; i++) expect((await zglos(env, poprawnyPomysl(), '5.5.5.5')).status).toBe(201);
    const szosta = await zglos(env, poprawnyPomysl(), '5.5.5.5');
    expect(szosta.status).toBe(429);
    expect(szosta.headers.get('Retry-After')).toBeTruthy();
    expect((await zglos(env, poprawnyPomysl(), '6.6.6.6')).status).toBe(201);
  });
  it('nie zapisuje surowego adresu IP', async () => {
    const env = noweSrodowisko();
    await zglos(env, poprawnyPomysl(), '5.5.5.5');
    const zrzut = JSON.stringify(env.DB.db.prepare('SELECT * FROM zgloszenia_limit').all());
    expect(zrzut).not.toContain('5.5.5.5');
    expect(zrzut).toMatch(/[0-9a-f]{64}/);
  });
});

describe('lista publiczna', () => {
  it('filtruje, sortuje i stronicuje; błędne parametry dają 400', async () => {
    const env = noweSrodowisko();
    const db = env.DB.db;
    const ins = db.prepare("INSERT INTO pomysly (tytul, opis, kategoria, podpis, status, utworzono) VALUES (?, 'opis opisu opisu opisu', ?, '', 'zatwierdzony', ?)");
    for (let i = 1; i <= 25; i++) ins.run(`Pomysł ${i}`, i % 2 ? 'Kosmos' : 'Retro', 1000 + i);
    db.prepare('INSERT INTO glosy VALUES (1, ?, 0)').run('a');
    db.prepare('INSERT INTO glosy VALUES (1, ?, 0)').run('b');

    const s1 = await (await zadaj(env, '/api/pomysly')).json();
    expect(s1.pomysly).toHaveLength(20);
    expect(s1.stron).toBe(2);
    expect(s1.pomysly[0].tytul).toBe('Pomysł 25');
    expect((await (await zadaj(env, '/api/pomysly?strona=2')).json()).pomysly).toHaveLength(5);
    const pop = await (await zadaj(env, '/api/pomysly?sort=popularne')).json();
    expect(pop.pomysly[0]).toMatchObject({ tytul: 'Pomysł 1', glosy: 2 });
    const kat = await (await zadaj(env, '/api/pomysly?kategoria=Retro')).json();
    expect(kat.razem).toBe(12);
    expect((await zadaj(env, '/api/pomysly?sort=x')).status).toBe(400);
    expect((await zadaj(env, '/api/pomysly?kategoria=x')).status).toBe(400);
  });
});

describe('głosowanie', () => {
  it('jeden głos na osobę; ponowne kliknięcie nic nie psuje', async () => {
    const env = noweSrodowisko();
    const id = await zatwierdzony(env);
    const g = (ip) => zadaj(env, `/api/pomysly/${id}/glos`, { metoda: 'POST', cialo: {}, ip });
    const a = await (await g('1.1.1.1')).json();
    const b = await g('1.1.1.1');
    expect(a).toMatchObject({ glosy: 1, nowy: true });
    expect(b.status).toBe(200);
    expect(await b.json()).toMatchObject({ glosy: 1, nowy: false, zaglosowano: true });
    expect((await (await g('2.2.2.2')).json()).glosy).toBe(2);
    const lista = await (await zadaj(env, '/api/pomysly', { ip: '1.1.1.1' })).json();
    expect(lista.pomysly[0]).toMatchObject({ glosy: 2, zaglosowano: true });
  });
  it('404 dla nieistniejącego lub niezatwierdzonego pomysłu', async () => {
    const env = noweSrodowisko();
    await zglos(env, poprawnyPomysl());
    expect((await zadaj(env, '/api/pomysly/1/glos', { metoda: 'POST', cialo: {} })).status).toBe(404);
    expect((await zadaj(env, '/api/pomysly/999/glos', { metoda: 'POST', cialo: {} })).status).toBe(404);
  });
});

describe('escapowanie', () => {
  it('treść ze znacznikami zwracana jest jako JSON (nosniff), bez modyfikacji', async () => {
    const env = noweSrodowisko();
    await zatwierdzony(env, { tytul: '<script>alert(1)</script>', podpis: '<img src=x>' });
    const res = await zadaj(env, '/api/pomysly');
    expect(res.headers.get('Content-Type')).toContain('application/json');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect((await res.json()).pomysly[0].tytul).toBe('<script>alert(1)</script>');
  });
  it('frontend nie używa innerHTML ani podobnych wstawek HTML', () => {
    const pliki = ['public/app.js', 'public/admin/admin.js'];
    for (const p of pliki) {
      const kod = readFileSync(new URL('../' + p, import.meta.url), 'utf8');
      expect(kod, p).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
    }
    expect(readdirSync(new URL('../public', import.meta.url))).toContain('app.js');
  });
});

describe('panel moderatora', () => {
  it('endpointy admina bez sesji dają 401', async () => {
    const env = noweSrodowisko();
    expect((await zadaj(env, '/api/admin/pomysly')).status).toBe(401);
    expect((await zadaj(env, '/api/admin/pomysly/1/status', { metoda: 'POST', cialo: { status: 'zatwierdzony' } })).status).toBe(401);
    expect((await zadaj(env, '/api/admin/pomysly/1', { metoda: 'DELETE' })).status).toBe(401);
  });
  it('odrzuca sfałszowane i wygasłe ciasteczka', async () => {
    const env = noweSrodowisko();
    const wazne = await zaloguj(env);
    const exp = Math.floor(Date.now() / 1000) + 999;
    for (const c of ['sesja=', 'sesja=abc', `sesja=${exp}.${'0'.repeat(64)}`, `sesja=1.${wazne.split('.')[1]}`]) {
      expect((await zadaj(env, '/api/admin/pomysly', { ciastko: c })).status).toBe(401);
    }
    expect((await zadaj(env, '/api/admin/pomysly', { ciastko: wazne })).status).toBe(200);
  });
  it('logowanie: złe hasło 401, ciasteczko HttpOnly+Secure+SameSite=Strict', async () => {
    const env = noweSrodowisko();
    expect((await zadaj(env, '/api/admin/logowanie', { metoda: 'POST', cialo: { haslo: 'zle' } })).status).toBe(401);
    const ok = await zadaj(env, '/api/admin/logowanie', { metoda: 'POST', cialo: { haslo: env.ADMIN_PASSWORD } });
    const c = ok.headers.get('Set-Cookie');
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/Secure/);
    expect(c).toMatch(/SameSite=Strict/);
  });
  it('limit prób logowania: po 5 błędach nawet dobre hasło daje 429', async () => {
    const env = noweSrodowisko();
    for (let i = 0; i < 5; i++) await zadaj(env, '/api/admin/logowanie', { metoda: 'POST', cialo: { haslo: 'zle' } });
    const res = await zadaj(env, '/api/admin/logowanie', { metoda: 'POST', cialo: { haslo: env.ADMIN_PASSWORD } });
    expect(res.status).toBe(429);
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });
  it('brak ADMIN_PASSWORD wyłącza panel', async () => {
    const env = noweSrodowisko();
    delete env.ADMIN_PASSWORD;
    expect((await zadaj(env, '/api/admin/logowanie', { metoda: 'POST', cialo: { haslo: '' } })).status).toBe(503);
    expect((await zadaj(env, '/api/admin/pomysly', { ciastko: 'sesja=1.2' })).status).toBe(401);
  });
  it('zatwierdzanie, ukrywanie i usuwanie (razem z głosami)', async () => {
    const env = noweSrodowisko();
    const id = await zatwierdzony(env);
    const ciastko = await zaloguj(env);
    await zadaj(env, `/api/pomysly/${id}/glos`, { metoda: 'POST', cialo: {} });
    expect((await (await zadaj(env, '/api/pomysly')).json()).razem).toBe(1);

    await zadaj(env, `/api/admin/pomysly/${id}/status`, { metoda: 'POST', cialo: { status: 'odrzucony' }, ciastko });
    expect((await (await zadaj(env, '/api/pomysly')).json()).razem).toBe(0);
    const lista = await (await zadaj(env, '/api/admin/pomysly?status=odrzucony', { ciastko })).json();
    expect(lista.liczniki.odrzucony).toBe(1);

    expect((await zadaj(env, `/api/admin/pomysly/${id}/status`, { metoda: 'POST', cialo: { status: 'x' }, ciastko })).status).toBe(400);
    expect((await zadaj(env, '/api/admin/pomysly/999/status', { metoda: 'POST', cialo: { status: 'oczekuje' }, ciastko })).status).toBe(404);
    expect((await zadaj(env, `/api/admin/pomysly/${id}`, { metoda: 'DELETE', ciastko })).status).toBe(200);
    expect(env.DB.db.prepare('SELECT COUNT(*) AS n FROM glosy').get().n).toBe(0);
    expect((await zadaj(env, `/api/admin/pomysly/${id}`, { metoda: 'DELETE', ciastko })).status).toBe(404);
  });
  it('/admin serwuje stronę panelu z nagłówkami bezpieczeństwa', async () => {
    const res = await zadaj(noweSrodowisko(), '/admin');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
});
