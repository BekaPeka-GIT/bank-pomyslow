// Panel moderatora. Treści użytkowników wstawiamy wyłącznie przez textContent.
'use strict';
const $ = (id) => document.getElementById(id);
const NAZWY = { oczekuje: 'Oczekujące', zatwierdzony: 'Zatwierdzone', odrzucony: 'Odrzucone' };
let status = 'oczekuje';

function el(nazwa, tekst, klasa) {
  const e = document.createElement(nazwa);
  if (tekst != null) e.textContent = tekst;
  if (klasa) e.className = klasa;
  return e;
}

async function zapytanie(url, metoda = 'GET', cialo) {
  const res = await fetch(url, {
    method: metoda,
    headers: cialo ? { 'Content-Type': 'application/json' } : metoda === 'POST' ? { 'Content-Type': 'application/json' } : {},
    body: cialo ? JSON.stringify(cialo) : metoda === 'POST' ? '{}' : undefined,
  });
  let dane = {};
  try { dane = await res.json(); } catch { /* brak JSON */ }
  if (!res.ok) { const e = new Error(dane.blad || 'Coś poszło nie tak.'); e.status = res.status; throw e; }
  return dane;
}

function pokaz(zalogowany) {
  $('logowanie').hidden = zalogowany;
  $('panel').hidden = !zalogowany;
}

function komunikat(tekst) {
  $('komunikat').replaceChildren(...(tekst ? [el('p', tekst, 'komunikat blad')] : []));
}

function przycisk(tekst, klasa, akcja) {
  const b = el('button', tekst, klasa);
  b.type = 'button';
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await akcja(); } catch (e) { komunikat(e.message); }
    wczytaj();
  });
  return b;
}

async function wczytaj() {
  try {
    const d = await zapytanie('/api/admin/pomysly?status=' + status);
    komunikat('');
    pokaz(true);
    for (const b of document.querySelectorAll('[data-status]')) {
      b.textContent = `${NAZWY[b.dataset.status]} (${d.liczniki[b.dataset.status]})`;
      b.setAttribute('aria-pressed', String(b.dataset.status === status));
    }
    $('lista').replaceChildren(...(d.pomysly.length ? d.pomysly.map(karta) : [el('p', 'Brak pomysłów w tej kategorii statusu.')]));
  } catch (e) {
    if (e.status === 401) pokaz(false); else komunikat(e.message);
  }
}

function karta(p) {
  const art = el('article', null, 'karta');
  art.append(el('h3', p.tytul), el('p', p.opis, 'opis'));
  art.append(el('p', `${p.kategoria} · ${p.podpis || 'bez podpisu'} · ${new Date(p.utworzono * 1000).toLocaleString('pl-PL')} · 👍 ${p.glosy}`, 'meta'));
  const akcje = el('div', null, 'akcje');
  const ustaw = (s) => () => zapytanie(`/api/admin/pomysly/${p.id}/status`, 'POST', { status: s });
  if (p.status !== 'zatwierdzony') akcje.append(przycisk('Zatwierdź', '', ustaw('zatwierdzony')));
  if (p.status === 'zatwierdzony') akcje.append(przycisk('Ukryj', 'drugi', ustaw('odrzucony')));
  if (p.status === 'oczekuje') akcje.append(przycisk('Odrzuć', 'drugi', ustaw('odrzucony')));
  akcje.append(przycisk('Usuń', 'grozny', async () => {
    if (confirm('Usunąć ten pomysł bezpowrotnie?')) await zapytanie(`/api/admin/pomysly/${p.id}`, 'DELETE');
  }));
  art.append(akcje);
  return art;
}

$('form-logowania').addEventListener('submit', async (zd) => {
  zd.preventDefault();
  try {
    await zapytanie('/api/admin/logowanie', 'POST', { haslo: $('haslo').value });
    $('haslo').value = '';
    wczytaj();
  } catch (e) { komunikat(e.message); }
});
for (const b of document.querySelectorAll('[data-status]')) {
  b.addEventListener('click', () => { status = b.dataset.status; wczytaj(); });
}
$('wyloguj').addEventListener('click', async () => { await zapytanie('/api/admin/wylogowanie', 'POST'); pokaz(false); });

wczytaj();
