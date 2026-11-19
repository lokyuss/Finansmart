CREATE TABLE community_profiles (
 user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 display_name text NOT NULL DEFAULT 'Participante' CHECK(length(btrim(display_name)) BETWEEN 1 AND 60),
 moderator boolean NOT NULL DEFAULT false
);
CREATE TABLE community_content (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 author_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('topic','reply','budget')),
 title text NOT NULL DEFAULT '' CHECK(length(title)<=120),
 body text NOT NULL DEFAULT '' CHECK(length(body)<=5000),
 theme text,
 parent_id uuid REFERENCES community_content ON DELETE CASCADE,
 linked_budget uuid REFERENCES community_content ON DELETE SET NULL,
 had_budget boolean NOT NULL DEFAULT false,
 snapshot jsonb,
 contexts jsonb NOT NULL DEFAULT '[]',
 hidden boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX community_feed ON community_content(kind, created_at DESC, id);
CREATE INDEX community_replies ON community_content(parent_id);
CREATE TABLE community_saves (
 user_id uuid REFERENCES users ON DELETE CASCADE,
 content_id uuid REFERENCES community_content ON DELETE CASCADE,
 PRIMARY KEY(user_id,content_id)
);
CREATE TABLE community_helpful (
 user_id uuid REFERENCES users ON DELETE CASCADE,
 content_id uuid REFERENCES community_content ON DELETE CASCADE,
 PRIMARY KEY(user_id,content_id)
);
CREATE TABLE community_blocks (
 user_id uuid REFERENCES users ON DELETE CASCADE,
 blocked_id uuid REFERENCES users ON DELETE CASCADE,
 PRIMARY KEY(user_id,blocked_id), CHECK(user_id<>blocked_id)
);
CREATE TABLE community_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reporter_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 content_id uuid NOT NULL REFERENCES community_content ON DELETE CASCADE,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(reporter_id,content_id)
);
CREATE TABLE community_previews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 payload jsonb NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes'
);
CREATE TABLE community_limits (
 user_id uuid REFERENCES users ON DELETE CASCADE,
 bucket text NOT NULL,
 window_start timestamptz NOT NULL DEFAULT now(),
 count integer NOT NULL DEFAULT 1,
 PRIMARY KEY(user_id,bucket)
);
