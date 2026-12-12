CREATE TABLE comments (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    journey_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ,

    CONSTRAINT comments_journey_fk
        FOREIGN KEY (journey_id)
        REFERENCES journeys(id)
        ON DELETE CASCADE,

    CONSTRAINT comments_author_fk
        FOREIGN KEY (author_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT comments_content_check
        CHECK (LENGTH(TRIM(content)) > 0)
);

CREATE INDEX comments_journey_idx
    ON comments (journey_id);

CREATE INDEX comments_author_idx
    ON comments (author_id);

CREATE INDEX comments_active_idx
    ON comments (journey_id, created_at, id)
    WHERE deleted_at IS NULL;