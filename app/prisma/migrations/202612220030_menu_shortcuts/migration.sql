-- Combinations pinned for one-tap entry in Novo pedido. Items only: prices always come from the current menu.
CREATE TABLE "MenuShortcut" (
  "id" SERIAL NOT NULL,
  "name" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "lines" JSONB NOT NULL,
  CONSTRAINT "MenuShortcut_pkey" PRIMARY KEY ("id")
);
