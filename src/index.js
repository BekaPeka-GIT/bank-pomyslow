// Bank pomysłów – Worker (Cloudflare Workers + D1). Specyfikacja: CLAUDE.md i zgłoszenie #1.

export const KATEGORIE = ['Strona bekapeka', 'Informatyka', 'Kosmos', 'Retro', 'Eko-programowanie', 'Film na YouTube', 'Short na YouTube', 'Aplikacja APK (Android)', 'Aplikacja WWW', 'Aplikacja na Windows', 'Aplikacja na DOS', 'Inne'];
export const STATUSY = ['oczekuje', 'zatwierdzony', 'odrzucony'];
const NA_STRONE = 20;
const LIMIT_ZGLOSZEN = 5; // na godzinę z jednego skrótu IP
const OKNO_ZGLOSZEN_S = 3600;
const LIMIT_PROB_LOGOWANIA = 5; // nieudanych prób w oknie
const OKNO_PROB_S = 15 * 60;
const SESJA_S = 8 * 3600;
const MAKS_BODY = 10_000;
// Podpisy zaufanych autorów – ich pomysły publikujemy od razu, bez moderacji (wielkość liter bez znaczenia).
export const ZAUFANE_PODPISY = ['pietro', 'bart'];
export const bezModeracji = (podpis) => ZAUFANE_PODPISY.includes(podpis.toLowerCase());

const NAGLOWKI_BEZPIECZENSTWA = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; " +
    "style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};

// ---------- pomocnicze ----------

const teraz = () => Math.floor(Date.now() / 1000);

function odpowiedz(dane, status = 200, naglowki = {}) {
  return Response.json(dane, { status, headers: { 'Cache-Control': 'no-store', ...naglowki } });
}
const blad = (status, komunikat, naglowki) => odpowiedz({ blad: komunikat }, status, naglowki);

function zNaglowkami(res) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(NAGLOWKI_BEZPIECZENSTWA)) r.headers.set(k, v);
  return r;
}

const hex = (bufor) => [...new Uint8Array(bufor)].map((b) => b.toString(16).padStart(2, '0')).join('');
const kodujUtf8 = (s) => new TextEncoder().encode(s);

export async function sha256(tekst) {
  return hex(await crypto.subtle.digest('SHA-256', kodujUtf8(tekst)));
}

// Skrót IP z solą (RODO: samego adresu nigdy nie zapisujemy).
async function skrotIp(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'brak-ip';
  return sha256(`${ip}|${env.IP_SALT || ''}`);
}

// Porównanie w stałym czasie (po zahashowaniu, więc długość nie wycieka).
async function rowne(a, b) {
  const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return r === 0;
}

async function hmac(env, tekst) {
  const klucz = await crypto.subtle.importKey(
    'raw', kodujUtf8(`${env.ADMIN_PASSWORD}|${env.IP_SALT || ''}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return hex(await crypto.subtle.sign('HMAC', klucz, kodujUtf8(tekst)));
}

async function czytajJson(request) {
  const tekst = await request.text();
  if (tekst.length > MAKS_BODY) return { blad: blad(413, 'Żądanie jest zbyt duże.') };
  try {
    const dane = JSON.parse(tekst);
    if (dane === null || typeof dane !== 'object' || Array.isArray(dane)) throw new Error();
    return { dane };
  } catch {
    return { blad: blad(400, 'Nieprawidłowe dane żądania (oczekiwano JSON).') };
  }
}

// ---------- walidacja ----------

const dlugosc = (s) => [...s].length; // liczymy znaki, nie jednostki UTF-16
const ZNAKI_STERUJACE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function walidujPomysl(dane) {
  const tekst = (v) => (typeof v === 'string' ? v : '');
  const tytul = tekst(dane.tytul).replace(/\s+/g, ' ').trim();
  const opis = tekst(dane.opis).replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const podpis = tekst(dane.podpis).replace(/\s+/g, ' ').trim();
  const kategoria = tekst(dane.kategoria);
  const bledy = [];
  if (dlugosc(tytul) < 5 || dlugosc(tytul) > 120) bledy.push('Tytuł musi mieć od 5 do 120 znaków.');
  if (dlugosc(opis) < 20 || dlugosc(opis) > 2000) bledy.push('Opis musi mieć od 20 do 2000 znaków.');
  if (!KATEGORIE.includes(kategoria)) bledy.push('Wybierz kategorię z listy.');
  if (dlugosc(podpis) > 40) bledy.push('Podpis może mieć najwyżej 40 znaków.');
  if ([tytul, opis, podpis].some((s) => ZNAKI_STERUJACE.test(s))) bledy.push('Tekst zawiera niedozwolone znaki.');
  return bledy.length ? { bledy } : { wartosci: { tytul, opis, kategoria, podpis } };
}

// ---------- Turnstile ----------

export async function weryfikujTurnstile(token, ip, env) {
  if (!token || typeof token !== 'string' || token.length > 2048) return false;
  const formularz = new FormData();
  formularz.append('secret', env.TURNSTILE_SECRET || '');
  formularz.append('response', token);
  if (ip) formularz.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: formularz });
    return (await res.json()).success === true;
  } catch {
    return false;
  }
}

// ---------- endpointy publiczne ----------

async function listaPomyslow(url, request, env) {
  const sort = url.searchParams.get('sort') || 'najnowsze';
  const kategoria = url.searchParams.get('kategoria') || '';
  const strona = Math.max(1, parseInt(url.searchParams.get('strona') || '1', 10) || 1);
  const kolejnosc = { najnowsze: 'p.utworzono DESC, p.id DESC', popularne: 'glosy DESC, p.utworzono DESC, p.id DESC' }[sort];
  if (!kolejnosc) return blad(400, 'Nieznany sposób sortowania (najnowsze lub popularne).');
  if (kategoria && !KATEGORIE.includes(kategoria)) return blad(400, 'Nieznana kategoria.');

  const gdzie = kategoria ? "p.status = 'zatwierdzony' AND p.kategoria = ?" : "p.status = 'zatwierdzony'";
  const filtr = kategoria ? [kategoria] : [];
  const ip = await skrotIp(request, env);

  const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM pomysly p WHERE ${gdzie}`).bind(...filtr).first();
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.tytul, p.opis, p.kategoria, p.podpis, p.utworzono,
            (SELECT COUNT(*) FROM glosy g WHERE g.pomysl_id = p.id) AS glosy,
            EXISTS (SELECT 1 FROM glosy g WHERE g.pomysl_id = p.id AND g.ip_hash = ?) AS zaglosowano
       FROM pomysly p WHERE ${gdzie} ORDER BY ${kolejnosc} LIMIT ? OFFSET ?`,
  ).bind(ip, ...filtr, NA_STRONE, (strona - 1) * NA_STRONE).all();

  return odpowiedz({
    pomysly: results.map((r) => ({ ...r, zaglosowano: !!r.zaglosowano })),
    strona,
    stron: Math.max(1, Math.ceil(n / NA_STRONE)),
    razem: n,
  });
}

async function zglosPomysl(request, env, zaleznosci) {
  const { dane, blad: b } = await czytajJson(request);
  if (b) return b;
  const wynik = walidujPomysl(dane);
  if (wynik.bledy) return odpowiedz({ blad: wynik.bledy[0], bledy: wynik.bledy }, 400);

  const ipSurowe = request.headers.get('CF-Connecting-IP') || '';
  if (!(await zaleznosci.weryfikujTurnstile(dane.turnstile, ipSurowe, env))) {
    return blad(403, 'Nie udało się potwierdzić, że jesteś człowiekiem. Odśwież stronę i spróbuj ponownie.');
  }

  const ip = await skrotIp(request, env);
  const t = teraz();
  await env.DB.prepare('DELETE FROM zgloszenia_limit WHERE utworzono < ?').bind(t - OKNO_ZGLOSZEN_S).run();
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM zgloszenia_limit WHERE ip_hash = ? AND utworzono >= ?')
    .bind(ip, t - OKNO_ZGLOSZEN_S).first();
  if (n >= LIMIT_ZGLOSZEN) {
    return blad(429, 'Przekroczono limit zgłoszeń (5 na godzinę). Spróbuj ponownie później.', { 'Retry-After': '3600' });
  }

  const { tytul, opis, kategoria, podpis } = wynik.wartosci;
  const zatwierdzony = bezModeracji(podpis);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO pomysly (tytul, opis, kategoria, podpis, status, utworzono) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(tytul, opis, kategoria, podpis, zatwierdzony ? 'zatwierdzony' : 'oczekuje', t),
    env.DB.prepare('INSERT INTO zgloszenia_limit (ip_hash, utworzono) VALUES (?, ?)').bind(ip, t),
  ]);
  const komunikat = zatwierdzony
    ? 'Dziękujemy! Pomysł został opublikowany.'
    : 'Dziękujemy! Pomysł pojawi się po zatwierdzeniu przez moderatora.';
  return odpowiedz({ ok: true, zatwierdzony, komunikat }, 201);
}

async function zaglosuj(id, request, env) {
  const pomysl = await env.DB.prepare("SELECT id FROM pomysly WHERE id = ? AND status = 'zatwierdzony'").bind(id).first();
  if (!pomysl) return blad(404, 'Nie znaleziono takiego pomysłu.');
  const ip = await skrotIp(request, env);
  // Klucz główny (pomysl_id, ip_hash) gwarantuje jeden głos; kolejne kliknięcie nic nie zmienia.
  const wynik = await env.DB.prepare('INSERT OR IGNORE INTO glosy (pomysl_id, ip_hash, utworzono) VALUES (?, ?, ?)')
    .bind(id, ip, teraz()).run();
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM glosy WHERE pomysl_id = ?').bind(id).first();
  return odpowiedz({ ok: true, glosy: n, zaglosowano: true, nowy: wynik.meta.changes > 0 });
}

// ---------- panel moderatora ----------

async function sesjaWazna(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const ciastko = (request.headers.get('Cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith('sesja='));
  if (!ciastko) return false;
  const [exp, podpis] = ciastko.slice(6).split('.');
  if (!/^\d+$/.test(exp || '') || !podpis || Number(exp) < teraz()) return false;
  return rowne(podpis, await hmac(env, `sesja:${exp}`));
}

const ciastkoSesji = (wartosc, maxAge) =>
  `sesja=${wartosc}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

async function zaloguj(request, env) {
  if (!env.ADMIN_PASSWORD) return blad(503, 'Panel moderatora nie jest skonfigurowany.');
  const { dane, blad: b } = await czytajJson(request);
  if (b) return b;
  const ip = await skrotIp(request, env);
  const t = teraz();
  await env.DB.prepare('DELETE FROM proby_logowania WHERE utworzono < ?').bind(t - OKNO_PROB_S).run();
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM proby_logowania WHERE ip_hash = ?').bind(ip).first();
  if (n >= LIMIT_PROB_LOGOWANIA) {
    return blad(429, 'Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za kilkanaście minut.', { 'Retry-After': String(OKNO_PROB_S) });
  }
  if (typeof dane.haslo !== 'string' || !(await rowne(dane.haslo, env.ADMIN_PASSWORD))) {
    await env.DB.prepare('INSERT INTO proby_logowania (ip_hash, utworzono) VALUES (?, ?)').bind(ip, t).run();
    return blad(401, 'Nieprawidłowe hasło.');
  }
  const exp = t + SESJA_S;
  return odpowiedz({ ok: true }, 200, { 'Set-Cookie': ciastkoSesji(`${exp}.${await hmac(env, `sesja:${exp}`)}`, SESJA_S) });
}

async function adminLista(url, env) {
  const status = url.searchParams.get('status') || 'oczekuje';
  if (!STATUSY.includes(status)) return blad(400, 'Nieznany status.');
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.tytul, p.opis, p.kategoria, p.podpis, p.status, p.utworzono,
            (SELECT COUNT(*) FROM glosy g WHERE g.pomysl_id = p.id) AS glosy
       FROM pomysly p WHERE p.status = ? ORDER BY p.utworzono ${status === 'oczekuje' ? 'ASC' : 'DESC'}, p.id DESC LIMIT 200`,
  ).bind(status).all();
  const liczniki = { oczekuje: 0, zatwierdzony: 0, odrzucony: 0 };
  const grupy = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM pomysly GROUP BY status').all();
  for (const g of grupy.results) liczniki[g.status] = g.n;
  return odpowiedz({ pomysly: results, liczniki });
}

async function adminZmienStatus(id, request, env) {
  const { dane, blad: b } = await czytajJson(request);
  if (b) return b;
  if (!STATUSY.includes(dane.status)) return blad(400, 'Nieznany status.');
  const w = await env.DB.prepare('UPDATE pomysly SET status = ? WHERE id = ?').bind(dane.status, id).run();
  return w.meta.changes ? odpowiedz({ ok: true }) : blad(404, 'Nie znaleziono takiego pomysłu.');
}

async function adminUsun(id, env) {
  // Głosy usuwamy jawnie (nie polegamy na kaskadzie).
  const wyniki = await env.DB.batch([
    env.DB.prepare('DELETE FROM glosy WHERE pomysl_id = ?').bind(id),
    env.DB.prepare('DELETE FROM pomysly WHERE id = ?').bind(id),
  ]);
  return wyniki[1].meta.changes ? odpowiedz({ ok: true }) : blad(404, 'Nie znaleziono takiego pomysłu.');
}

// ---------- routing ----------

async function api(request, env, zaleznosci, url) {
  const { pathname } = url;
  const metoda = request.method;

  if (pathname === '/api/zdrowie') return odpowiedz({ ok: true });
  if (pathname === '/api/konfiguracja' && metoda === 'GET') {
    return odpowiedz({ turnstileSiteKey: env.TURNSTILE_SITE_KEY || '', kategorie: KATEGORIE });
  }

  // Ochrona przed CSRF: zapytania zmieniające dane muszą być JSON-em z własnej domeny.
  if (metoda !== 'GET' && metoda !== 'HEAD') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return blad(403, 'Niedozwolone źródło żądania.');
    if (metoda === 'POST' && !(request.headers.get('Content-Type') || '').includes('application/json')) {
      return blad(415, 'Oczekiwano nagłówka Content-Type: application/json.');
    }
  }

  let m;
  if (pathname === '/api/pomysly') {
    if (metoda === 'GET') return listaPomyslow(url, request, env);
    if (metoda === 'POST') return zglosPomysl(request, env, zaleznosci);
    return blad(405, 'Niedozwolona metoda.', { Allow: 'GET, POST' });
  }
  if ((m = pathname.match(/^\/api\/pomysly\/(\d{1,12})\/glos$/))) {
    return metoda === 'POST' ? zaglosuj(Number(m[1]), request, env) : blad(405, 'Niedozwolona metoda.', { Allow: 'POST' });
  }

  if (pathname === '/api/admin/logowanie') {
    return metoda === 'POST' ? zaloguj(request, env) : blad(405, 'Niedozwolona metoda.', { Allow: 'POST' });
  }
  if (pathname.startsWith('/api/admin/')) {
    if (!(await sesjaWazna(request, env))) return blad(401, 'Wymagane logowanie.');
    if (pathname === '/api/admin/wylogowanie' && metoda === 'POST') {
      return odpowiedz({ ok: true }, 200, { 'Set-Cookie': ciastkoSesji('', 0) });
    }
    if (pathname === '/api/admin/pomysly' && metoda === 'GET') return adminLista(url, env);
    if ((m = pathname.match(/^\/api\/admin\/pomysly\/(\d{1,12})$/)) && metoda === 'DELETE') return adminUsun(Number(m[1]), env);
    if ((m = pathname.match(/^\/api\/admin\/pomysly\/(\d{1,12})\/status$/)) && metoda === 'POST') {
      return adminZmienStatus(Number(m[1]), request, env);
    }
  }
  return blad(404, 'Nie znaleziono.');
}

export async function obsluz(request, env, zaleznosci = { weryfikujTurnstile }) {
  const url = new URL(request.url);
  try {
    if (url.pathname.startsWith('/api/')) return zNaglowkami(await api(request, env, zaleznosci, url));
    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      // Strona panelu to zwykły plik statyczny; dane i tak chroni API.
      return zNaglowkami(await env.ASSETS.fetch(new Request(new URL('/admin/', url), request)));
    }
    return zNaglowkami(await env.ASSETS.fetch(request));
  } catch (e) {
    console.error('Błąd serwera:', e && e.message);
    return zNaglowkami(blad(500, 'Wystąpił błąd serwera. Spróbuj ponownie później.'));
  }
}

export default {
  fetch: (request, env) => obsluz(request, env),
};
