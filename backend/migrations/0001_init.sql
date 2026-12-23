CREATE TABLE vehicles (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    type       text NOT NULL CHECK (type IN ('motorcycle', 'car', 'bicycle', 'other')),
    color      text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tags (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    vehicle_id uuid NOT NULL REFERENCES vehicles (id) ON DELETE CASCADE,
    source     text NOT NULL CHECK (source IN ('apple', 'google')),
    -- The name of a key, never the key itself. A P-224 private key is longer than
    -- 32 characters in base64 or hex, so a pasted key is rejected.
    key_ref    text NOT NULL CHECK (key_ref ~ '^[A-Za-z0-9_-]{1,32}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (vehicle_id, source)
);

CREATE TABLE locations (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    vehicle_id  uuid NOT NULL REFERENCES vehicles (id) ON DELETE CASCADE,
    lat         double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lng         double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
    -- The upper bound also rejects NaN, which PostgreSQL sorts above every number.
    accuracy_m  double precision NOT NULL CHECK (accuracy_m >= 0 AND accuracy_m < 'Infinity'),
    seen_at     timestamptz NOT NULL,
    source      text NOT NULL CHECK (source IN ('apple', 'google')),
    received_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (vehicle_id, source, seen_at)
);

CREATE INDEX locations_vehicle_seen_at_idx ON locations (vehicle_id, seen_at DESC);
