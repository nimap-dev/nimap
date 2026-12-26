-- +goose Up
CREATE TYPE auth.security_event_kind AS ENUM (
  'login',
  'login_failed',
  'logout',
  'user_created',
  'user_updated',
  'user_deleted',
  'role_changed',
  'password_changed',
  'password_reset',
  'identity_linked',
  'identity_unlinked',
  'api_key_created',
  'api_key_revoked',
  'api_key_rejected'
);

CREATE TABLE auth.security_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  kind auth.security_event_kind NOT NULL,

  user_id UUID,
  user_name text,
  actor_id UUID,
  actor_name text,

  ip inet,
  user_agent text,
  details jsonb NOT NULL DEFAULT '{}'
);

CREATE INDEX security_events_user_id_idx
  ON auth.security_events (user_id, id DESC)
  WHERE user_id IS NOT NULL;
CREATE INDEX security_events_actor_id_idx
  ON auth.security_events (actor_id, id DESC)
  WHERE actor_id IS NOT NULL;
CREATE INDEX security_events_occurred_at_idx
  ON auth.security_events (occurred_at);
CREATE INDEX security_events_rejected_key_ip_idx
  ON auth.security_events (ip, occurred_at)
  WHERE kind = 'api_key_rejected';

-- +goose Down
DROP TABLE auth.security_events;
DROP TYPE auth.security_event_kind;
