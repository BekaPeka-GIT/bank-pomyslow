# Bank pomysłów · bekapeka

Odwiedzający bekapeka.org zgłaszają ciekawe pomysły, przeglądają zatwierdzone i głosują na najlepsze.

- Strona: https://pomysly.bekapeka.org
- Technologia: Cloudflare Workers + D1 + Turnstile, czysty HTML/CSS/JS
- Aplikację rozwija agent AI (Claude Code w GitHub Actions) na podstawie zgłoszeń z etykietą `agent`;
  każdą zmianę zatwierdza człowiek (pull request), wdrożenie wykonuje serwer administratora.

## Lokalnie
    npm ci
    cp .dev.vars.example .dev.vars   # wartości testowe
    npx wrangler d1 migrations apply DB --local
    npm run dev

## Licencja
MIT
