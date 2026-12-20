-- CreateTable
CREATE TABLE "ImportantQuestions" (
    "userId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "attemptId" UUID,
    "testId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportantQuestions_pkey" PRIMARY KEY ("userId","questionId")
);

-- CreateIndex
CREATE INDEX "ImportantQuestions_userId_updatedAt_idx" ON "ImportantQuestions"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "ImportantQuestions_attemptId_idx" ON "ImportantQuestions"("attemptId");

-- AddForeignKey
ALTER TABLE "ImportantQuestions" ADD CONSTRAINT "ImportantQuestions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportantQuestions" ADD CONSTRAINT "ImportantQuestions_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportantQuestions" ADD CONSTRAINT "ImportantQuestions_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "StudentAttempts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
