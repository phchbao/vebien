DROP TABLE usage_daily;
DROP TABLE ai_spend;

-- One row per AI request; allowances and the month's spending are counted from it.
-- client_key is an account id or a keyed hash of a network address, emptied once the day is over.
-- day and month are Vietnam time. micro_usd holds the highest possible cost until the real one is known.
CREATE TABLE ai_requests (
  id TEXT PRIMARY KEY,
  client_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('generation', 'advice', 'report')),
  day TEXT NOT NULL,
  month TEXT NOT NULL,
  micro_usd INTEGER NOT NULL CHECK (micro_usd >= 0),
  refunded INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_ai_requests_client_key_day ON ai_requests (client_key, day);
CREATE INDEX idx_ai_requests_month ON ai_requests (month, micro_usd);
CREATE INDEX idx_ai_reports_created_at ON ai_reports (created_at);
