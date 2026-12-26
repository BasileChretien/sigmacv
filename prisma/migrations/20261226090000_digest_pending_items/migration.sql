-- What the scheduled re-syncs found for an account that asked for the email
-- updates and that it has not been told about: item ids of its own CV, nothing
-- else. Emptied when the email goes out, when the owner opens the editor and
-- when the emails are turned off.
ALTER TABLE "User" ADD COLUMN "digestPendingIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
