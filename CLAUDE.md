# Bank pomysłów – instrukcje dla agenta

Aplikacja dla odwiedzających bekapeka.org: każdy może zgłosić ciekawy pomysł, przejrzeć zatwierdzone
pomysły i zagłosować na najlepsze. Adres docelowy: https://pomysly.bekapeka.org

## Stos (nie zmieniaj bez wyraźnej prośby właściciela)
- **Cloudflare Workers** (`src/index.js`, moduły ES, bez frameworka) + **statyczne pliki** w `public/`
  (binding `ASSETS`).
- **Cloudflare D1** (SQLite), binding `DB`; schemat wyłącznie przez migracje w `migrations/NNNN_opis.sql`.
- **Cloudflare Turnstile** przeciw botom: klucz publiczny w `env.TURNSTILE_SITE_KEY` (wrangler.toml, [vars]),
  sekret w `env.TURNSTILE_SECRET` (sekret Workera – NIGDY w kodzie ani w repo).
- Frontend: czysty HTML + CSS + mały JS (bez bundlera, bez CDN, bez zewnętrznych czcionek i skryptów
  poza `https://challenges.cloudflare.com/turnstile/v0/api.js`).
- Testy: `npm test` (vitest). Sprawdzenie budowania: `npm run check` (wrangler deploy --dry-run).

## Sekrety Workera (ustawia administrator, nie agent)
`TURNSTILE_SECRET`, `ADMIN_PASSWORD`, `IP_SALT`. W kodzie tylko `env.NAZWA`. W testach używaj wartości testowych.

## Zasady
- Repozytorium jest PUBLICZNE: żadnych haseł, tokenów, kluczy, adresów e-mail ani danych osobowych w kodzie,
  testach, commitach i opisach PR. Plik `.dev.vars` jest w .gitignore.
- Interfejs po polsku (poprawna polszczyzna, „cudzysłowy”, półpauzy), działa na telefonie, dostępny
  (etykiety formularzy, kontrast, obsługa klawiatury).
- Bezpieczeństwo: zapytania SQL tylko z parametrami (`prepare().bind()`), escapowanie treści użytkownika przy
  wyświetlaniu (nigdy innerHTML z danymi użytkownika), limity długości pól, nagłówki CSP/X-Content-Type-Options,
  ochrona panelu admina (hasło z `env.ADMIN_PASSWORD`, ciasteczko HttpOnly+Secure+SameSite=Strict podpisane HMAC,
  porównanie w stałym czasie, limit prób logowania).
- RODO: nie zbieramy e-maili ani nazwisk. Adres IP tylko jako skrót SHA-256(IP + `env.IP_SALT`) – do limitu
  zgłoszeń i jednego głosu na osobę. Krótka informacja o prywatności w stopce.
- Każda strona HTML (także panel admina) ma ikonę: `<link rel="icon" href="/favicon.png">` i
  `<link rel="apple-touch-icon" href="/apple-touch-icon.png">` – pliki z logo BekaPeka są w `public/`, nie usuwaj ich.
- Najmniejsza potrzebna zmiana, czytelny kod z krótkimi komentarzami po polsku.
- Przed zakończeniem: `npm ci && npm test && npm run check` muszą przejść.
- Na koniec otwórz pull request (albo podaj link do jego utworzenia) z opisem po polsku: co zrobiono,
  jak przetestowano, jakie migracje trzeba zastosować.
