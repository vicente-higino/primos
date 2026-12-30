-- Answers the team wrote for common questions on WhatsApp. Rows are only added: the last one of each answer is in use.
CREATE TABLE "WaAnswer" (
    "id" SERIAL NOT NULL,
    "answer" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "phrases" TEXT[],
    "text" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaAnswer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WaAnswer_answer_id_idx" ON "WaAnswer"("answer", "id");
