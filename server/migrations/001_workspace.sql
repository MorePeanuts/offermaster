CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Shanghai',
  verified_for text CHECK(verified_for IN ('preview','external')),
  email_enabled boolean NOT NULL DEFAULT false,
  code_digest text,
  code_expires timestamptz,
  code_attempts int NOT NULL DEFAULT 0,
  CHECK (NOT email_enabled OR verified_for IS NOT NULL)
);

CREATE TABLE sessions (
  digest text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires);

-- The application, including its small collection of parallel activities, is
-- the concurrency boundary. Keep a full immutable draft at each version.
CREATE TABLE applications (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  version int NOT NULL DEFAULT 1,
  draft jsonb NOT NULL,
  import_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX applications_import ON applications(owner_id, import_id) WHERE import_id IS NOT NULL;

CREATE TABLE history (
  owner_id uuid NOT NULL,
  app_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  version int NOT NULL,
  label text NOT NULL,
  snapshot jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, app_id, version),
  FOREIGN KEY (owner_id, app_id) REFERENCES applications(owner_id, id) ON DELETE CASCADE
);

-- In-app visibility (notice_at) is independent of SMTP success. Tokens fence
-- late completions after lease expiry, reschedules and cancellation.
CREATE TABLE reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  app_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  revision int NOT NULL,
  due_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  run_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK
    (status IN ('pending','sending','sent','failed','cancelled','expired','merged','inbox')),
  token uuid,
  attempts int NOT NULL DEFAULT 0,
  notice_at timestamptz,
  title text,
  is_read boolean NOT NULL DEFAULT false,
  FOREIGN KEY (owner_id, app_id) REFERENCES applications(owner_id, id) ON DELETE CASCADE,
  UNIQUE (owner_id, app_id, activity_id, revision, due_at)
);
CREATE INDEX reminders_due ON reminders(run_at) WHERE status IN ('pending','sending');
CREATE INDEX reminders_visible ON reminders(owner_id, notice_at DESC) WHERE notice_at IS NOT NULL;
