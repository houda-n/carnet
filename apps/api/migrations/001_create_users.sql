CREATE TABLE users (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user',
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT users_role_check
        CHECK (role IN ('user', 'admin')),

    CONSTRAINT users_name_check
        CHECK (LENGTH(TRIM(name)) > 0),

    CONSTRAINT users_email_check
        CHECK (LENGTH(TRIM(email)) > 0)
);

CREATE UNIQUE INDEX users_email_unique_idx
    ON users (LOWER(email));