BEGIN;
CREATE TABLE steps (
  owner_id uuid NOT NULL,
  app_id uuid NOT NULL,
  id uuid NOT NULL,
  position integer NOT NULL,
  stage text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  status text NOT NULL CHECK (status IN ('active','waiting','done','passed','failed','cancelled')),
  is_primary boolean NOT NULL,
  recorded_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  note text NOT NULL,
  PRIMARY KEY (owner_id,app_id,id),
  FOREIGN KEY (owner_id,app_id) REFERENCES applications(owner_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX steps_primary ON steps(owner_id,app_id) WHERE is_primary;
ALTER TABLE activities ADD COLUMN step_id uuid,
  ADD CONSTRAINT activities_step FOREIGN KEY (owner_id,app_id,step_id)
  REFERENCES steps(owner_id,app_id,id) DEFERRABLE INITIALLY DEFERRED;

-- Legacy schedules have no reliable step identity. Preserve them at application level.
UPDATE applications SET step = regexp_replace(step, '^\s+|\s+$', '', 'g');
INSERT INTO steps (owner_id,app_id,id,position,stage,name,status,is_primary,recorded_at,updated_at,note)
SELECT owner_id,id,gen_random_uuid(),0,stage,step,
  CASE WHEN status = 'closed' THEN 'done' ELSE 'active' END,true,updated_at,updated_at,''
FROM applications WHERE step <> '';
COMMIT;
