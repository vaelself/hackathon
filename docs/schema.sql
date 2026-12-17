-- Поле 55. Таблицы сервиса и связи между ними.
-- Тот же состав описан в service/schema.js; тест tests/service.test.js сверяет оба описания
-- и исполняет этот файл в SQLite; сервер создаёт по нему базу (server/sqlite-store.js).
-- Форматы: деньги в копейках целым числом, даты строкой ГГГГ-ММ-ДД, списки текстом JSON, признаки числами 0 и 1.

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  system TEXT NOT NULL,
  owner TEXT NOT NULL,
  access TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('real', 'simulated')),
  holds TEXT NOT NULL
);

CREATE TABLE farms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  district TEXT NOT NULL,
  simulated INTEGER NOT NULL
);

CREATE TABLE fields (
  id TEXT PRIMARY KEY,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  source_id TEXT NOT NULL REFERENCES sources(id),
  cadastral TEXT,
  crop TEXT NOT NULL,
  area_ha REAL NOT NULL CHECK (area_ha > 0),
  region TEXT NOT NULL,
  district TEXT NOT NULL
);

CREATE TABLE policies (
  id TEXT PRIMARY KEY,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  field_id TEXT NOT NULL REFERENCES fields(id),
  source_id TEXT NOT NULL REFERENCES sources(id),
  insurer TEXT NOT NULL,
  program TEXT NOT NULL,
  risk TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  sum_kopecks INTEGER NOT NULL CHECK (sum_kopecks > 0),
  advance_share REAL NOT NULL,
  premium_kopecks INTEGER NOT NULL,
  subsidy_kopecks INTEGER NOT NULL
);

CREATE TABLE claims (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL REFERENCES policies(id),
  event_id TEXT NOT NULL UNIQUE,
  event_date TEXT NOT NULL,
  risk TEXT NOT NULL,
  known_at TEXT NOT NULL,
  reported_at TEXT NOT NULL,
  status TEXT NOT NULL,
  opened_at TEXT NOT NULL
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id),
  source_id TEXT NOT NULL REFERENCES sources(id),
  condition TEXT NOT NULL CHECK (condition IN ('U1', 'U2', 'U3')),
  external_id TEXT NOT NULL,
  issuer TEXT NOT NULL,
  method TEXT NOT NULL,
  doc_date TEXT NOT NULL,
  status TEXT NOT NULL,
  finding TEXT NOT NULL,
  url TEXT NOT NULL,
  simulated INTEGER NOT NULL,
  payload TEXT NOT NULL,
  payload_hash TEXT NOT NULL
);

CREATE TABLE checks (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id),
  step TEXT NOT NULL,
  source_ids TEXT NOT NULL,
  result TEXT NOT NULL,
  note TEXT NOT NULL,
  at TEXT NOT NULL,
  UNIQUE (claim_id, step)
);

CREATE TABLE decisions (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id),
  after_step TEXT NOT NULL,
  decision TEXT NOT NULL,
  state TEXT NOT NULL,
  rule TEXT NOT NULL,
  amount_kopecks INTEGER NOT NULL,
  independent_count INTEGER NOT NULL,
  reasons TEXT NOT NULL,
  missing TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE wallets (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('emission', 'budget', 'insurer', 'farm', 'target', 'seller')),
  balance_kopecks INTEGER NOT NULL
);

CREATE TABLE sellers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  wallet_id TEXT NOT NULL REFERENCES wallets(id),
  categories TEXT NOT NULL,
  simulated INTEGER NOT NULL
);

CREATE TABLE batches (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id),
  seller_id TEXT NOT NULL REFERENCES sellers(id),
  category TEXT NOT NULL,
  product TEXT NOT NULL,
  used_by_transfer TEXT
);

CREATE TABLE transfers (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  from_wallet TEXT NOT NULL REFERENCES wallets(id),
  to_wallet TEXT NOT NULL REFERENCES wallets(id),
  amount_kopecks INTEGER NOT NULL CHECK (amount_kopecks > 0),
  purpose TEXT NOT NULL,
  category TEXT,
  claim_id TEXT REFERENCES claims(id),
  batch_id TEXT REFERENCES batches(id),
  at TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE
);

CREATE TABLE refusals (
  id TEXT PRIMARY KEY,
  wallet_id TEXT NOT NULL REFERENCES wallets(id),
  seller_id TEXT,
  category TEXT,
  amount_kopecks INTEGER NOT NULL,
  batch_id TEXT,
  reason TEXT NOT NULL,
  at TEXT NOT NULL
);

-- Заявки, введённые вручную в разделе «Проверка заявки». Решение пересчитывает сервис, форма, погода и история решений хранятся как JSON.
CREATE TABLE assessments (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL,
  region TEXT NOT NULL,
  district TEXT NOT NULL,
  event_date TEXT NOT NULL,
  decision TEXT NOT NULL,
  rule TEXT NOT NULL,
  amount_kopecks INTEGER NOT NULL,
  form TEXT NOT NULL,
  weather TEXT,
  history TEXT NOT NULL,
  saved_at TEXT NOT NULL
);

-- Один аванс на заявку: второй перевод на целевой кошелёк по той же заявке база не примет.
CREATE UNIQUE INDEX one_advance_per_claim ON transfers (claim_id) WHERE to_wallet = 'W-FARM-TARGET';
CREATE INDEX documents_by_claim ON documents (claim_id);
CREATE INDEX transfers_by_claim ON transfers (claim_id);
