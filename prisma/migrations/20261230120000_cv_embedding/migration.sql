-- The owner's opt-in to let other websites show one section of the public page
-- in an iframe (/p/<slug>/embed), and the sites allowed to frame it (empty =
-- none, a single '*' = any https site). Off for everyone until the owner turns it on.
ALTER TABLE "Cv" ADD COLUMN "allowEmbedding" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Cv" ADD COLUMN "embedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[];
