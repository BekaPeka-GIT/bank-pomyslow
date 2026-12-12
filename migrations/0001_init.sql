-- Bank pomysłów: schemat początkowy.
-- Czasy w sekundach UNIX. Adresy IP przechowujemy wyłącznie jako skrót SHA-256(IP + sól).

CREATE TABLE pomysly (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tytul       TEXT NOT NULL,
  opis        TEXT NOT NULL,
  kategoria   TEXT NOT NULL,
  podpis      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'oczekuje' CHECK (status IN ('oczekuje', 'zatwierdzony', 'odrzucony')),
  utworzono   INTEGER NOT NULL
);
CREATE INDEX idx_pomysly_status_data ON pomysly (status, utworzono);

-- Jeden głos na pomysł na osobę (skrót IP).
CREATE TABLE glosy (
  pomysl_id   INTEGER NOT NULL REFERENCES pomysly (id) ON DELETE CASCADE,
  ip_hash     TEXT NOT NULL,
  utworzono   INTEGER NOT NULL,
  PRIMARY KEY (pomysl_id, ip_hash)
);

-- Limit zgłoszeń (osobna tabela, by usunięcie spamu nie zerowało limitu).
CREATE TABLE zgloszenia_limit (
  ip_hash     TEXT NOT NULL,
  utworzono   INTEGER NOT NULL
);
CREATE INDEX idx_zgloszenia_limit ON zgloszenia_limit (ip_hash, utworzono);

-- Nieudane próby logowania do panelu moderatora.
CREATE TABLE proby_logowania (
  ip_hash     TEXT NOT NULL,
  utworzono   INTEGER NOT NULL
);
CREATE INDEX idx_proby_logowania ON proby_logowania (ip_hash, utworzono);
