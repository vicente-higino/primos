-- Ingredients made in the restaurant: what a recipe takes, and each batch made.
-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN     "recipeYield" DECIMAL(18,3);

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "productionId" INTEGER,
ADD COLUMN     "value" DECIMAL(18,6);

-- CreateTable
CREATE TABLE "RecipePart" (
    "madeId" INTEGER NOT NULL,
    "ingredientId" INTEGER NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "RecipePart_pkey" PRIMARY KEY ("madeId","ingredientId")
);

-- CreateTable
CREATE TABLE "Production" (
    "id" SERIAL NOT NULL,
    "ingredientId" INTEGER NOT NULL,
    "batches" DECIMAL(18,3) NOT NULL,
    "expected" DECIMAL(18,3) NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "cost" DECIMAL(18,6) NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMPTZ(3),
    "undoneBy" TEXT,
    "undoReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "Production_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecipePart_ingredientId_idx" ON "RecipePart"("ingredientId");

-- CreateIndex
CREATE INDEX "Production_ingredientId_idx" ON "Production"("ingredientId");

-- CreateIndex
CREATE INDEX "StockMovement_productionId_idx" ON "StockMovement"("productionId");

-- AddForeignKey
ALTER TABLE "RecipePart" ADD CONSTRAINT "RecipePart_madeId_fkey" FOREIGN KEY ("madeId") REFERENCES "Ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipePart" ADD CONSTRAINT "RecipePart_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Production" ADD CONSTRAINT "Production_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_productionId_fkey" FOREIGN KEY ("productionId") REFERENCES "Production"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Ingredient" ADD CONSTRAINT "recipe_yield" CHECK ("recipeYield" > 0);
ALTER TABLE "RecipePart" ADD CONSTRAINT "recipe_part" CHECK (quantity > 0 AND "madeId" <> "ingredientId");
ALTER TABLE "Production" ADD CONSTRAINT "production_amounts" CHECK (batches > 0 AND expected > 0 AND quantity > 0 AND cost >= 0);
