-- Photos sent in the chat.
CREATE TABLE chat_photos (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    image        BLOB    NOT NULL,
    content_type TEXT    NOT NULL,
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
