-- CreateTable
CREATE TABLE "KallyLpfScore" (
    "model" TEXT NOT NULL,
    "taskClass" TEXT NOT NULL,
    "ok" INTEGER NOT NULL DEFAULT 0,
    "fail" INTEGER NOT NULL DEFAULT 0,
    "ms" INTEGER NOT NULL DEFAULT 0,
    "out" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KallyLpfScore_pkey" PRIMARY KEY ("model","taskClass")
);
