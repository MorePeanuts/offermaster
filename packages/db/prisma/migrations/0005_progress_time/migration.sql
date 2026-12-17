ALTER TABLE applications ADD COLUMN progress_at timestamptz;
UPDATE applications SET progress_at = updated_at;
ALTER TABLE applications ALTER COLUMN progress_at SET DEFAULT now(),
  ALTER COLUMN progress_at SET NOT NULL;

ALTER TABLE activities ADD COLUMN reserved_at timestamptz,
  ADD CONSTRAINT activities_reservation CHECK (reserved_at IS NULL OR (
    kind = 'window' AND duration IS NOT NULL AND starts_at IS NOT NULL AND ends_at IS NOT NULL
    AND reserved_at >= starts_at AND reserved_at + duration * interval '1 minute' <= ends_at
  ));
