// Strona główna Banku pomysłów. Treści użytkowników wstawiamy wyłącznie przez textContent.
'use strict';
const $ = (id) => document.getElementById(id);
const stan = { strona: 1, stron: 1, kluczTurnstile: '', widget: null };

function el(nazwa, tekst, klasa) {
  const e = document.createElement(nazwa);
  if (tekst != null) e.textContent = tekst;
  if (klasa) e.className = klasa;
  return e;
}

async function zapytanie(url, opcje) {
  const res = await fetch(url, opcje);
  let dane = {};
  try { dane = await res.json(); } catch { /* brak JSON */ }
  if (!res.ok) throw new Error(dane.blad || 'Coś poszło nie tak. Spróbuj ponownie.');
  return dane;
}

function komunikat(tekst, rodzaj) {
  const k = $('wynik');
  k.replaceChildren();
  if (tekst) k.append(el('p', tekst, 'komunikat ' + rodzaj));
}

function karta(p) {
  const art = el('article', null, 'karta');
  art.append(el('h3', p.tytul), el('p', p.opis, 'opis'));
  const data = new Date(p.utworzono * 1000).toLocaleDateString('pl-PL');
  art.append(el('p', `${p.kategoria} · ${p.podpis ? p.podpis + ' · ' : ''}${data}`, 'meta'));
  const przycisk = el('button', `👍 ${p.glosy}`);
  przycisk.type = 'button';
  przycisk.setAttribute('aria-pressed', String(p.zaglosowano));
  przycisk.setAttribute('aria-label', `Głosuj na pomysł „${p.tytul}”. Liczba głosów: ${p.glosy}`);
  przycisk.addEventListener('click', async () => {
    przycisk.disabled = true;
    try {
      const w = await zapytanie(`/api/pomysly/${p.id}/glos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      przycisk.textContent = `👍 ${w.glosy}`;
      przycisk.setAttribute('aria-pressed', 'true');
    } catch (e) { alert(e.message); }
    przycisk.disabled = false;
  });
  art.append(przycisk);
  return art;
}

async function wczytaj() {
  const q = new URLSearchParams({ sort: $('sort').value, strona: stan.strona });
  if ($('filtr').value) q.set('kategoria', $('filtr').value);
  try {
    const d = await zapytanie('/api/pomysly?' + q);
    stan.stron = d.stron;
    $('lista').replaceChildren(...(d.pomysly.length ? d.pomysly.map(karta) : [el('p', 'Brak pomysłów do wyświetlenia.')]));
    $('strona-info').textContent = `Strona ${d.strona} z ${d.stron}`;
    $('poprzednia').disabled = d.strona <= 1;
    $('nastepna').disabled = d.strona >= d.stron;
  } catch (e) {
    $('lista').replaceChildren(el('p', e.message, 'komunikat blad'));
  }
}

function rysujTurnstile() {
  // Uwaga: element z id="turnstile" nadpisałby window.turnstile – dlatego pole ma id="turnstile-pole".
  if (!tsGotowy() || !stan.kluczTurnstile || stan.widget !== null) return;
  stan.widget = window.turnstile.render('#turnstile-pole', { sitekey: stan.kluczTurnstile });
}
window.turnstileGotowy = rysujTurnstile;
function tsGotowy() { return !!window.turnstile && typeof window.turnstile.render === 'function'; }

async function start() {
  const konf = await zapytanie('/api/konfiguracja');
  stan.kluczTurnstile = konf.turnstileSiteKey;
  for (const k of konf.kategorie) {
    $('filtr').append(new Option(k, k));
    $('kategoria').append(new Option(k, k));
  }
  rysujTurnstile();
  wczytaj();
}

$('sort').addEventListener('change', () => { stan.strona = 1; wczytaj(); });
$('filtr').addEventListener('change', () => { stan.strona = 1; wczytaj(); });
$('poprzednia').addEventListener('click', () => { stan.strona--; wczytaj(); });
$('nastepna').addEventListener('click', () => { stan.strona++; wczytaj(); });

$('formularz').addEventListener('submit', async (zd) => {
  zd.preventDefault();
  const f = zd.target;
  const token = tsGotowy() && stan.widget !== null ? window.turnstile.getResponse(stan.widget) : '';
  if (!token) return komunikat('Potwierdź, że nie jesteś robotem.', 'blad');
  $('wyslij').disabled = true;
  try {
    const d = await zapytanie('/api/pomysly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tytul: f.tytul.value, opis: f.opis.value, kategoria: f.kategoria.value, podpis: f.podpis.value, turnstile: token }),
    });
    komunikat(d.komunikat, 'ok');
    f.reset();
    if (d.zatwierdzony) wczytaj(); // opublikowany od razu – odśwież listę
  } catch (e) {
    komunikat(e.message, 'blad');
  }
  if (tsGotowy() && stan.widget !== null) window.turnstile.reset(stan.widget);
  $('wyslij').disabled = false;
});

start().catch((e) => { $('lista').replaceChildren(el('p', e.message, 'komunikat blad')); });
