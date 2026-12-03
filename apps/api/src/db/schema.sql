CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  solver TEXT NOT NULL,
  input_kind TEXT NOT NULL,
  suite TEXT,
  instance_label TEXT NOT NULL,
  instance_hash TEXT NOT NULL,
  n INTEGER NOT NULL,
  seed INTEGER NOT NULL,
  time_limit_sec REAL NOT NULL,
  coordinate_source TEXT NOT NULL,
  config_json TEXT NOT NULL,
  customers_json TEXT NOT NULL,
  coords_json TEXT NOT NULL,
  init_event_json TEXT,
  summary_json TEXT,
  feasible INTEGER,
  best_cost INTEGER,
  completion_time INTEGER,
  total_iters INTEGER,
  total_ms REAL,
  time_to_best_ms REAL,
  error_message TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS best_solutions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  iter INTEGER NOT NULL,
  elapsed_ms REAL NOT NULL,
  travel_cost INTEGER NOT NULL,
  completion_time INTEGER NOT NULL,
  waiting_time INTEGER NOT NULL,
  feasible INTEGER NOT NULL,
  source TEXT NOT NULL,
  destroy_op TEXT,
  repair_op TEXT,
  route_json TEXT NOT NULL,
  finish_time_json TEXT NOT NULL,
  UNIQUE(job_id, seq),
  FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS telemetry_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL,
  iter INTEGER NOT NULL,
  elapsed_ms REAL NOT NULL,
  payload_json TEXT NOT NULL,
  FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_best_solutions_job_seq ON best_solutions(job_id, seq);
CREATE INDEX IF NOT EXISTS idx_telemetry_job_iter ON telemetry_samples(job_id, iter);
