-- The online store as a channel of its own. Alone in its file: a new value cannot be used in the transaction that adds it.
ALTER TYPE "Source" ADD VALUE IF NOT EXISTS 'Online';
