-- CreateTable
CREATE TABLE "KallyPersonSpend" (
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KallyPersonSpend_pkey" PRIMARY KEY ("userId","month")
);

-- AddForeignKey
ALTER TABLE "KallyPersonSpend" ADD CONSTRAINT "KallyPersonSpend_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

