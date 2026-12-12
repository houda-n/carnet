\set ON_ERROR_STOP on

BEGIN;

SELECT pg_advisory_xact_lock(20261212);

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

SELECT NOT EXISTS (
    SELECT 1 FROM schema_migrations WHERE version = 1
) AS pending \gset

\if :pending
    \ir 001_create_users.sql

    INSERT INTO schema_migrations (version, name)
    VALUES (1, 'create_users');
\endif

SELECT NOT EXISTS (
    SELECT 1 FROM schema_migrations WHERE version = 2
) AS pending \gset

\if :pending
    \ir 002_create_journeys.sql

    INSERT INTO schema_migrations (version, name)
    VALUES (2, 'create_journeys');
\endif

SELECT NOT EXISTS (
    SELECT 1 FROM schema_migrations WHERE version = 3
) AS pending \gset

\if :pending
    \ir 003_create_steps.sql

    INSERT INTO schema_migrations (version, name)
    VALUES (3, 'create_steps');
\endif

SELECT NOT EXISTS (
    SELECT 1 FROM schema_migrations WHERE version = 4
) AS pending \gset

\if :pending
    \ir 004_create_comments.sql

    INSERT INTO schema_migrations (version, name)
    VALUES (4, 'create_comments');
\endif

COMMIT;

\echo Migrations terminees avec succes