CREATE TABLE steps (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    journey_id INTEGER NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    photo_url TEXT NOT NULL,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    position INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT steps_journey_fk
        FOREIGN KEY (journey_id)
        REFERENCES journeys(id)
        ON DELETE CASCADE,

    CONSTRAINT steps_position_check
        CHECK (position >= 0),

    CONSTRAINT steps_latitude_check
        CHECK (latitude BETWEEN -90 AND 90),

    CONSTRAINT steps_longitude_check
        CHECK (longitude BETWEEN -180 AND 180),

    CONSTRAINT steps_coordinates_check
        CHECK (
            (latitude IS NULL) = (longitude IS NULL)
        ),

    CONSTRAINT steps_unique_position
        UNIQUE (journey_id, position)
        DEFERRABLE INITIALLY IMMEDIATE
);