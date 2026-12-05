CREATE TABLE production_tenant (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,63}$')
);

CREATE TABLE production_account (
  tenant_id text NOT NULL REFERENCES production_tenant(id),
  user_id text NOT NULL CHECK (user_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  issuer text NOT NULL,
  subject text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, user_id),
  UNIQUE (issuer, subject),
  CHECK (length(issuer) BETWEEN 9 AND 2048 AND issuer LIKE 'https://%'),
  CHECK (length(subject) BETWEEN 1 AND 255)
);
