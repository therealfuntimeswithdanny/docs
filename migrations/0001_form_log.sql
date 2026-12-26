-- What was sent to forms that hide their scores (see src/worker/formLog.ts).
-- Rows are only ever added, and only removed when the form is deleted.
CREATE TABLE IF NOT EXISTS form_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  form TEXT NOT NULL,
  respondent TEXT NOT NULL,
  response TEXT NOT NULL,
  cid TEXT NOT NULL,
  record TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS form_log_form ON form_log (owner, form, id);
CREATE INDEX IF NOT EXISTS form_log_respondent ON form_log (respondent, at);
