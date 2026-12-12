CREATE TABLE journeys (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    visibility VARCHAR(20) NOT NULL DEFAULT 'private',
    cover_image TEXT,
    tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT journeys_author_fk
        FOREIGN KEY (author_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT journeys_visibility_check
        CHECK (visibility IN ('public', 'private')),

    CONSTRAINT journeys_title_check
        CHECK (LENGTH(TRIM(title)) BETWEEN 1 AND 200)
);

CREATE INDEX journeys_author_idx
    ON journeys (author_id);

CREATE INDEX journeys_visibility_idx
    ON journeys (visibility);

CREATE INDEX journeys_created_at_idx
    ON journeys (created_at DESC, id DESC);

CREATE INDEX journeys_search_idx
    ON journeys USING GIN (
        to_tsvector(
            'simple'::regconfig,
            COALESCE(title, '') || ' ' || COALESCE(summary, '')
        )
    );

CREATE FUNCTION update_journey_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journeys_updated_at_trigger
BEFORE UPDATE ON journeys
FOR EACH ROW
EXECUTE FUNCTION update_journey_timestamp();