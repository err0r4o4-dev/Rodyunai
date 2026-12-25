CREATE TABLE owner_password (
    -- There is one owner, so there is at most one row.
    id         boolean PRIMARY KEY DEFAULT true CHECK (id),
    salt       bytea NOT NULL CHECK (octet_length(salt) = 16),
    hash       bytea NOT NULL CHECK (octet_length(hash) = 32),
    iterations integer NOT NULL CHECK (iterations > 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    -- SHA-256 of the token, so a copy of the database cannot be used to sign in.
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
