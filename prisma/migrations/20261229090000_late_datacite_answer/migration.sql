-- DataCite's answer to an owner's sync when it came after the sync had stopped
-- waiting for it. The next sync uses it and deletes it.
CREATE TABLE "LateDataciteAnswer" (
    "userId" TEXT NOT NULL,
    "orcid" TEXT NOT NULL,
    "outputs" JSONB NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LateDataciteAnswer_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "LateDataciteAnswer" ADD CONSTRAINT "LateDataciteAnswer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
