-- Codes replace the owner's password. Vehicles, tags, and locations stay as they are.
DROP TABLE owner_password;

CREATE TABLE access_codes (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    -- NULL is the owner's code. There is one code for the owner and one for each vehicle.
    vehicle_id uuid UNIQUE NULLS NOT DISTINCT REFERENCES vehicles (id) ON DELETE CASCADE,
    -- SHA-256 of the code. Codes are random, so they need no salt or slow hash.
    code_hash  bytea NOT NULL UNIQUE CHECK (octet_length(code_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Sessions opened with the password have no code, so everyone signs in again.
DELETE FROM sessions;
ALTER TABLE sessions ADD COLUMN code_id uuid NOT NULL REFERENCES access_codes (id) ON DELETE CASCADE;
CREATE INDEX sessions_code_id_idx ON sessions (code_id);
