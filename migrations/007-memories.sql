-- Something lasting the user told the chat about themselves or how it should act.
CREATE TABLE memories (
    id         INTEGER PRIMARY KEY,
    text       TEXT NOT NULL,
    -- The date the memory is about, like a birthdate, not when it was saved.
    day        TEXT CHECK (date(day) IS day),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
