-- The rate of weight change aimed for, in lb a week, from a target's day until the next target's.
-- Old targets are kept, since the weight trend needs to know when the rate may have changed.
CREATE TABLE weight_targets (
    day              TEXT PRIMARY KEY CHECK (date(day) IS day),
    rate_lb_per_week REAL NOT NULL,
    created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
