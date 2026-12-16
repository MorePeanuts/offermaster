BEGIN;
-- Refuse to migrate a partial legacy write. The exact original document stays
-- in its immutable history row, including any unrecognised extension fields.
LOCK TABLE applications IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM applications a LEFT JOIN history h
      ON (a.owner_id,a.id,a.version)=(h.owner_id,h.app_id,h.version)
    WHERE h.snapshot IS DISTINCT FROM a.draft
  ) THEN
    RAISE EXCEPTION 'An application has no matching history snapshot';
  END IF;
END $$;

ALTER TABLE applications
  ADD COLUMN company text, ADD COLUMN role text, ADD COLUMN type text,
  ADD COLUMN plan text, ADD COLUMN stage text, ADD COLUMN step text,
  ADD COLUMN status text, ADD COLUMN result text, ADD COLUMN waiting text,
  ADD COLUMN batch text, ADD COLUMN city text, ADD COLUMN channel text,
  ADD COLUMN url text, ADD COLUMN notes text, ADD COLUMN tags text[],
  ADD COLUMN extra jsonb;
UPDATE applications SET
  company=draft->>'company', role=draft->>'role', type=draft->>'type',
  plan=draft->>'plan', stage=draft->>'stage', step=draft->>'step',
  status=draft->>'status', result=draft->>'result', waiting=draft->>'waiting',
  batch=draft->>'batch', city=draft->>'city', channel=draft->>'channel',
  url=draft->>'url', notes=draft->>'notes', extra=draft->'extra',
  tags=ARRAY(SELECT jsonb_array_elements_text(draft->'tags'));
ALTER TABLE applications
  ALTER company SET NOT NULL, ALTER role SET NOT NULL, ALTER type SET NOT NULL,
  ALTER plan SET NOT NULL, ALTER stage SET NOT NULL, ALTER step SET NOT NULL,
  ALTER status SET NOT NULL, ALTER result SET NOT NULL, ALTER waiting SET NOT NULL,
  ALTER batch SET NOT NULL, ALTER city SET NOT NULL, ALTER channel SET NOT NULL,
  ALTER url SET NOT NULL, ALTER notes SET NOT NULL, ALTER tags SET NOT NULL,
  ALTER extra SET NOT NULL, ADD CHECK (status IN ('active','paused','closed'));
CREATE INDEX applications_board ON applications(owner_id, status, stage);

CREATE TABLE activities (
  owner_id uuid NOT NULL,
  app_id uuid NOT NULL,
  id uuid NOT NULL,
  position integer NOT NULL,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('event','window','deadline','followup')),
  starts_at timestamptz,
  ends_at timestamptz,
  starts_on date,
  ends_on date,
  timezone text NOT NULL,
  duration integer,
  reminders integer[] NOT NULL,
  remind_on_open boolean,
  status text NOT NULL CHECK (status IN ('pending','done','cancelled')),
  note text NOT NULL,
  url text NOT NULL,
  PRIMARY KEY (owner_id,app_id,id),
  FOREIGN KEY (owner_id,app_id) REFERENCES applications(owner_id,id) ON DELETE CASCADE,
  CHECK ((starts_at IS NOT NULL AND starts_on IS NULL AND ends_on IS NULL)
      OR (starts_on IS NOT NULL AND starts_at IS NULL AND ends_at IS NULL)),
  CHECK (ends_at > starts_at AND ends_on > starts_on),
  CHECK (kind <> 'window' OR ends_at IS NOT NULL OR ends_on IS NOT NULL)
);
CREATE INDEX activities_time ON activities(owner_id, status, starts_at);
CREATE INDEX activities_day ON activities(owner_id, status, starts_on);

INSERT INTO activities
  (owner_id,app_id,id,position,title,kind,starts_at,ends_at,starts_on,ends_on,
   timezone,duration,reminders,remind_on_open,status,note,url)
SELECT a.owner_id,a.id,(x->>'id')::uuid,ordinal-1,x->>'title',x->>'kind',
  CASE WHEN NOT (x->>'dateOnly')::boolean THEN (x->>'start')::timestamptz END,
  CASE WHEN NOT (x->>'dateOnly')::boolean THEN (x->>'end')::timestamptz END,
  CASE WHEN (x->>'dateOnly')::boolean THEN (x->>'start')::date END,
  CASE WHEN (x->>'dateOnly')::boolean THEN (x->>'end')::date END,
  x->>'timezone',(x->>'duration')::integer,
  ARRAY(SELECT jsonb_array_elements_text(x->'reminders')::integer),
  (x->>'remindOnOpen')::boolean,x->>'status',x->>'note',x->>'url'
FROM applications a CROSS JOIN LATERAL
  jsonb_array_elements(a.draft->'activities') WITH ORDINALITY AS entry(x,ordinal);

ALTER TABLE applications DROP COLUMN draft;
COMMIT;
