-- Runs once, on a brand-new Postgres volume. Each domain service owns its own database;
-- the auth database ("authapp") is created by POSTGRES_DB. Add one line per new service.
CREATE DATABASE demo_service;
CREATE DATABASE billing_service;
