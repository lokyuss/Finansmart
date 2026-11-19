CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  email text UNIQUE,
  password_hash text,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((is_demo AND email IS NULL AND password_hash IS NULL)
      OR (NOT is_demo AND email IS NOT NULL AND password_hash IS NOT NULL))
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  UNIQUE (user_id, kind, id)
);
CREATE UNIQUE INDEX categories_name ON categories (user_id, kind, lower(name));

CREATE TABLE transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  category_id uuid NOT NULL,
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 120),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  booked_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, kind, category_id) REFERENCES categories (user_id, kind, id)
);
CREATE INDEX transactions_month ON transactions (user_id, booked_on DESC);

CREATE TABLE monthly_budgets (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  month_start date NOT NULL CHECK (extract(day FROM month_start) = 1),
  limit_cents integer NOT NULL CHECK (limit_cents > 0),
  PRIMARY KEY (user_id, month_start)
);
