-- What the scheduled re-syncs found for an account that asked for the email
-- updates and that it has not been told about: item ids of its own CV, nothing
-- else. Emptied when the email goes out, when the owner opens the editor and
-- when the emails are turned off.
ALTER TABLE "User" ADD COLUMN "digestPendingIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
-- Every item id a scheduled re-sync has seen on that CV. A source that fails
-- once drops its entries until the next sync brings them back: this tells a
-- returning entry from a new one. Emptied when the emails are turned off.
ALTER TABLE "User" ADD COLUMN "digestKnownIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
