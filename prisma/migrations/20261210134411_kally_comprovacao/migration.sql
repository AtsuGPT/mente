-- AlterTable
ALTER TABLE "KallyLearningEvent" ADD COLUMN     "confidence" DOUBLE PRECISION,
ADD COLUMN     "difficulty" INTEGER,
ADD COLUMN     "dimension" TEXT,
ADD COLUMN     "grader" TEXT,
ADD COLUMN     "independence" TEXT,
ADD COLUMN     "multipleChoice" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "probeId" TEXT,
ADD COLUMN     "probeKind" TEXT,
ADD COLUMN     "response" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "result" JSONB,
ADD COLUMN     "score" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "KallyLearningTopic" ADD COLUMN     "dims" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "embedModel" TEXT,
ADD COLUMN     "level" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sinceEvidence" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stability" DOUBLE PRECISION NOT NULL DEFAULT 1,
ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'exploracao',
ADD COLUMN     "vector" vector;

-- CreateTable
CREATE TABLE "KallyProbe" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "expected" TEXT NOT NULL,
    "criteria" JSONB NOT NULL DEFAULT '[]',
    "difficulty" INTEGER NOT NULL DEFAULT 2,
    "misconceptionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'aberta',
    "hints" INTEGER NOT NULL DEFAULT 0,
    "waited" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),

    CONSTRAINT "KallyProbe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KallyMisconception" (
    "id" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'candidata',
    "hits" INTEGER NOT NULL DEFAULT 1,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KallyMisconception_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KallyConceptLink" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "origin" TEXT NOT NULL DEFAULT 'kally',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KallyConceptLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KallyTurnTrace" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT,
    "data" JSONB NOT NULL,
    "content" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KallyTurnTrace_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KallyProbe_conversationId_status_idx" ON "KallyProbe"("conversationId", "status");

-- CreateIndex
CREATE INDEX "KallyProbe_environmentId_userId_createdAt_idx" ON "KallyProbe"("environmentId", "userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KallyMisconception_topicId_key_key" ON "KallyMisconception"("topicId", "key");

-- CreateIndex
CREATE INDEX "KallyConceptLink_toId_idx" ON "KallyConceptLink"("toId");

-- CreateIndex
CREATE UNIQUE INDEX "KallyConceptLink_fromId_toId_kind_key" ON "KallyConceptLink"("fromId", "toId", "kind");

-- CreateIndex
CREATE INDEX "KallyTurnTrace_environmentId_userId_createdAt_idx" ON "KallyTurnTrace"("environmentId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "KallyTurnTrace_conversationId_createdAt_idx" ON "KallyTurnTrace"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "KallyTurnTrace_expiresAt_idx" ON "KallyTurnTrace"("expiresAt");

-- AddForeignKey
ALTER TABLE "KallyProbe" ADD CONSTRAINT "KallyProbe_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "KallyLearningTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KallyMisconception" ADD CONSTRAINT "KallyMisconception_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "KallyLearningTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KallyConceptLink" ADD CONSTRAINT "KallyConceptLink_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "KallyLearningTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KallyConceptLink" ADD CONSTRAINT "KallyConceptLink_toId_fkey" FOREIGN KEY ("toId") REFERENCES "KallyLearningTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
