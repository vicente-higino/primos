BEGIN;
-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('active', 'inactive', 'archived', 'restricted');

-- CreateEnum
CREATE TYPE "OfferKind" AS ENUM ('promotion', 'reward', 'points', 'cashback', 'card', 'tiers', 'referral');

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('draft', 'active', 'paused', 'archived');

-- CreateEnum
CREATE TYPE "CouponStatus" AS ENUM ('active', 'paused', 'canceled');

-- CreateEnum
CREATE TYPE "UseState" AS ENUM ('reserved', 'used', 'released');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('points', 'cashback', 'stamps');

-- CreateEnum
CREATE TYPE "ReferralState" AS ENUM ('waiting', 'review', 'rewarded', 'refused', 'reversed');

-- DropIndex
DROP INDEX "Customer_phone_key";

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "anonymizedAt" TIMESTAMPTZ(3),
ADD COLUMN     "birthDay" INTEGER,
ADD COLUMN     "birthMonth" INTEGER,
ADD COLUMN     "birthYear" INTEGER,
ADD COLUMN     "business" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "document" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "enrolledAt" TIMESTAMPTZ(3),
ADD COLUMN     "mergedIntoId" INTEGER,
ADD COLUMN     "origin" TEXT,
ADD COLUMN     "preferences" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "preferredMethod" TEXT,
ADD COLUMN     "preferredName" TEXT,
ADD COLUMN     "preferredSource" "Source",
ADD COLUMN     "referralCode" TEXT,
ADD COLUMN     "registeredAt" TIMESTAMPTZ(3),
ADD COLUMN     "shared" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" "CustomerStatus" NOT NULL DEFAULT 'active',
ADD COLUMN     "whatsapp" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cashback" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "feeDiscount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CustomerPhone" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "phone" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "CustomerPhone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerNote" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(3),
    "removedBy" TEXT,

    CONSTRAINT "CustomerNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tag" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "tone" TEXT NOT NULL DEFAULT 'neutral',
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerTag" (
    "customerId" INTEGER NOT NULL,
    "tagId" INTEGER NOT NULL,

    CONSTRAINT "CustomerTag_pkey" PRIMARY KEY ("customerId","tagId")
);

-- CreateTable
CREATE TABLE "Segment" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "dynamic" BOOLEAN NOT NULL,
    "rules" JSONB,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Segment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SegmentMember" (
    "segmentId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,

    CONSTRAINT "SegmentMember_pkey" PRIMARY KEY ("segmentId","customerId")
);

-- CreateTable
CREATE TABLE "Consent" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "channel" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "source" TEXT NOT NULL,
    "policy" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Consent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Offer" (
    "id" SERIAL NOT NULL,
    "kind" "OfferKind" NOT NULL,
    "name" TEXT NOT NULL,
    "status" "OfferStatus" NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 0,
    "draft" JSONB,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "campaignId" INTEGER,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferVersion" (
    "offerId" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfferVersion_pkey" PRIMARY KEY ("offerId","version")
);

-- CreateTable
CREATE TABLE "OfferImage" (
    "offerId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "OfferImage_pkey" PRIMARY KEY ("offerId")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "objective" TEXT NOT NULL,
    "segmentId" INTEGER,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "budget" INTEGER,
    "maxUses" INTEGER,
    "perCustomer" INTEGER,
    "owner" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" "OfferStatus" NOT NULL DEFAULT 'draft',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Coupon" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "offerId" INTEGER NOT NULL,
    "batch" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "customerId" INTEGER,
    "segmentId" INTEGER,
    "startsOn" DATE,
    "endsOn" DATE,
    "maxUses" INTEGER,
    "perCustomer" INTEGER,
    "perDay" INTEGER,
    "minCents" INTEGER,
    "maxDiscountCents" INTEGER,
    "status" "CouponStatus" NOT NULL DEFAULT 'active',
    "key" TEXT,
    "orderId" TEXT,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderPricing" (
    "orderId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OrderPricing_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "BenefitUse" (
    "id" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "customerId" INTEGER,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "offerId" INTEGER,
    "offerVersion" INTEGER,
    "couponId" INTEGER,
    "grantId" INTEGER,
    "campaignId" INTEGER,
    "itemCents" INTEGER NOT NULL DEFAULT 0,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "points" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "approvedBy" TEXT,
    "state" "UseState" NOT NULL DEFAULT 'reserved',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMPTZ(3),
    "releasedAt" TIMESTAMPTZ(3),

    CONSTRAINT "BenefitUse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletEntry" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "currency" "Currency" NOT NULL,
    "offerId" INTEGER NOT NULL,
    "offerVersion" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresOn" DATE,
    "orderId" TEXT,
    "sourceId" INTEGER,
    "reversesId" INTEGER,
    "key" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "deviceId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletSplit" (
    "outId" INTEGER NOT NULL,
    "lotId" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "WalletSplit_pkey" PRIMARY KEY ("outId","lotId")
);

-- CreateTable
CREATE TABLE "RewardGrant" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "offerId" INTEGER NOT NULL,
    "offerVersion" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "cardId" INTEGER,
    "expiresOn" DATE,
    "canceledAt" TIMESTAMPTZ(3),
    "canceledBy" TEXT,
    "key" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RewardGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TierEntry" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "offerId" INTEGER NOT NULL,
    "tier" TEXT,
    "name" TEXT NOT NULL DEFAULT '',
    "heldUntil" DATE,
    "lapsedOn" DATE,
    "reason" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TierEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Referral" (
    "id" SERIAL NOT NULL,
    "referrerId" INTEGER NOT NULL,
    "referredId" INTEGER NOT NULL,
    "state" "ReferralState" NOT NULL DEFAULT 'waiting',
    "orderId" TEXT,
    "detail" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedBy" TEXT,

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerMerge" (
    "id" SERIAL NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "targetId" INTEGER NOT NULL,
    "before" JSONB NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMPTZ(3),
    "undoneBy" TEXT,

    CONSTRAINT "CustomerMerge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewItem" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "customerId" INTEGER,
    "orderId" TEXT,
    "detail" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),
    "closedBy" TEXT,
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ReviewItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageTemplate" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSettings" (
    "id" INTEGER NOT NULL,
    "values" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CrmSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmEvent" (
    "id" SERIAL NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "customerId" INTEGER,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerPhone_phone_idx" ON "CustomerPhone"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPhone_customerId_phone_key" ON "CustomerPhone"("customerId", "phone");

-- CreateIndex
CREATE INDEX "CustomerNote_customerId_id_idx" ON "CustomerNote"("customerId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_nameKey_key" ON "Tag"("nameKey");

-- CreateIndex
CREATE INDEX "CustomerTag_tagId_idx" ON "CustomerTag"("tagId");

-- CreateIndex
CREATE UNIQUE INDEX "Segment_nameKey_key" ON "Segment"("nameKey");

-- CreateIndex
CREATE INDEX "SegmentMember_customerId_idx" ON "SegmentMember"("customerId");

-- CreateIndex
CREATE INDEX "Consent_customerId_channel_id_idx" ON "Consent"("customerId", "channel", "id");

-- CreateIndex
CREATE INDEX "Offer_kind_status_idx" ON "Offer"("kind", "status");

-- CreateIndex
CREATE INDEX "Offer_campaignId_idx" ON "Offer"("campaignId");

-- CreateIndex
CREATE INDEX "Campaign_segmentId_idx" ON "Campaign"("segmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_key_key" ON "Coupon"("key");

-- CreateIndex
CREATE INDEX "Coupon_offerId_id_idx" ON "Coupon"("offerId", "id");

-- CreateIndex
CREATE INDEX "Coupon_batch_idx" ON "Coupon"("batch");

-- CreateIndex
CREATE INDEX "Coupon_customerId_idx" ON "Coupon"("customerId");

-- CreateIndex
CREATE INDEX "Coupon_segmentId_idx" ON "Coupon"("segmentId");

-- CreateIndex
CREATE INDEX "Coupon_orderId_idx" ON "Coupon"("orderId");

-- CreateIndex
CREATE INDEX "BenefitUse_orderId_idx" ON "BenefitUse"("orderId");

-- CreateIndex
CREATE INDEX "BenefitUse_offerId_state_idx" ON "BenefitUse"("offerId", "state");

-- CreateIndex
CREATE INDEX "BenefitUse_couponId_state_idx" ON "BenefitUse"("couponId", "state");

-- CreateIndex
CREATE INDEX "BenefitUse_campaignId_state_idx" ON "BenefitUse"("campaignId", "state");

-- CreateIndex
CREATE INDEX "BenefitUse_customerId_id_idx" ON "BenefitUse"("customerId", "id");

-- CreateIndex
CREATE INDEX "BenefitUse_usedAt_idx" ON "BenefitUse"("usedAt");

-- CreateIndex
CREATE INDEX "BenefitUse_grantId_idx" ON "BenefitUse"("grantId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletEntry_key_key" ON "WalletEntry"("key");

-- CreateIndex
CREATE INDEX "WalletEntry_customerId_currency_offerId_id_idx" ON "WalletEntry"("customerId", "currency", "offerId", "id");

-- CreateIndex
CREATE INDEX "WalletEntry_orderId_idx" ON "WalletEntry"("orderId");

-- CreateIndex
CREATE INDEX "WalletEntry_offerId_idx" ON "WalletEntry"("offerId");

-- CreateIndex
CREATE INDEX "WalletEntry_expiresOn_idx" ON "WalletEntry"("expiresOn");

-- CreateIndex
CREATE INDEX "WalletEntry_createdAt_idx" ON "WalletEntry"("createdAt");

-- CreateIndex
CREATE INDEX "WalletSplit_lotId_idx" ON "WalletSplit"("lotId");

-- CreateIndex
CREATE UNIQUE INDEX "RewardGrant_key_key" ON "RewardGrant"("key");

-- CreateIndex
CREATE INDEX "RewardGrant_customerId_id_idx" ON "RewardGrant"("customerId", "id");

-- CreateIndex
CREATE INDEX "RewardGrant_offerId_idx" ON "RewardGrant"("offerId");

-- CreateIndex
CREATE INDEX "TierEntry_customerId_id_idx" ON "TierEntry"("customerId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Referral_referredId_key" ON "Referral"("referredId");

-- CreateIndex
CREATE INDEX "Referral_referrerId_idx" ON "Referral"("referrerId");

-- CreateIndex
CREATE INDEX "Referral_state_idx" ON "Referral"("state");

-- CreateIndex
CREATE INDEX "CustomerMerge_sourceId_idx" ON "CustomerMerge"("sourceId");

-- CreateIndex
CREATE INDEX "CustomerMerge_targetId_idx" ON "CustomerMerge"("targetId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewItem_key_key" ON "ReviewItem"("key");

-- CreateIndex
CREATE INDEX "ReviewItem_closedAt_idx" ON "ReviewItem"("closedAt");

-- CreateIndex
CREATE INDEX "CrmEvent_customerId_id_idx" ON "CrmEvent"("customerId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_referralCode_key" ON "Customer"("referralCode");

-- CreateIndex
CREATE INDEX "Customer_phone_idx" ON "Customer"("phone");

-- CreateIndex
CREATE INDEX "Customer_mergedIntoId_idx" ON "Customer"("mergedIntoId");

-- CreateIndex
CREATE INDEX "Customer_birthMonth_birthDay_idx" ON "Customer"("birthMonth", "birthDay");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPhone" ADD CONSTRAINT "CustomerPhone_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNote" ADD CONSTRAINT "CustomerNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerTag" ADD CONSTRAINT "CustomerTag_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerTag" ADD CONSTRAINT "CustomerTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SegmentMember" ADD CONSTRAINT "SegmentMember_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "Segment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SegmentMember" ADD CONSTRAINT "SegmentMember_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consent" ADD CONSTRAINT "Consent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferVersion" ADD CONSTRAINT "OfferVersion_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferImage" ADD CONSTRAINT "OfferImage_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "Segment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "Segment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderPricing" ADD CONSTRAINT "OrderPricing_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BenefitUse" ADD CONSTRAINT "BenefitUse_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BenefitUse" ADD CONSTRAINT "BenefitUse_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BenefitUse" ADD CONSTRAINT "BenefitUse_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BenefitUse" ADD CONSTRAINT "BenefitUse_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BenefitUse" ADD CONSTRAINT "BenefitUse_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "RewardGrant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BenefitUse" ADD CONSTRAINT "BenefitUse_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletEntry" ADD CONSTRAINT "WalletEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletEntry" ADD CONSTRAINT "WalletEntry_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletEntry" ADD CONSTRAINT "WalletEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletSplit" ADD CONSTRAINT "WalletSplit_outId_fkey" FOREIGN KEY ("outId") REFERENCES "WalletEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletSplit" ADD CONSTRAINT "WalletSplit_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "WalletEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardGrant" ADD CONSTRAINT "RewardGrant_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardGrant" ADD CONSTRAINT "RewardGrant_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TierEntry" ADD CONSTRAINT "TierEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_referredId_fkey" FOREIGN KEY ("referredId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Profiles from before keep no registration date. Only new ones get it.
ALTER TABLE "Customer" ALTER COLUMN "registeredAt" SET DEFAULT CURRENT_TIMESTAMP;
-- One profile per number, unless staff said it is someone else.
CREATE UNIQUE INDEX "one_profile_per_phone" ON "Customer" ("phone") WHERE NOT "shared";
ALTER TABLE "Customer" ADD CONSTRAINT "valid_customer" CHECK (
  num_nonnulls("birthDay", "birthMonth") IN (0, 2) AND ("birthDay" IS NULL OR ("birthMonth" BETWEEN 1 AND 12 AND "birthDay" BETWEEN 1 AND 31))
  AND ("birthYear" IS NULL OR ("birthDay" IS NOT NULL AND "birthYear" BETWEEN 1900 AND 2100))
  AND "mergedIntoId" IS DISTINCT FROM "id" AND ("mergedIntoId" IS NULL OR "shared")
);
ALTER TABLE "Order" ADD CONSTRAINT "valid_discounts" CHECK ("discount" >= 0 AND "feeDiscount" >= 0 AND "cashback" >= 0);
ALTER TABLE "Segment" ADD CONSTRAINT "valid_segment" CHECK ("dynamic" = ("rules" IS NOT NULL));
ALTER TABLE "Offer" ADD CONSTRAINT "valid_offer" CHECK ("version" >= 0 AND ("status" <> 'active' OR "version" > 0));
ALTER TABLE "Campaign" ADD CONSTRAINT "valid_campaign" CHECK ("endsOn" >= "startsOn" AND "budget" > 0 AND "maxUses" > 0 AND "perCustomer" > 0);
ALTER TABLE "Coupon" ADD CONSTRAINT "valid_coupon" CHECK (
  "code" ~ '^[A-Z0-9]{3,32}$' AND "maxUses" > 0 AND "perCustomer" > 0 AND "perDay" > 0 AND "minCents" >= 0 AND "maxDiscountCents" > 0 AND ("endsOn" IS NULL OR "startsOn" IS NULL OR "endsOn" >= "startsOn")
);
ALTER TABLE "BenefitUse" ADD CONSTRAINT "valid_benefit" CHECK (
  "itemCents" >= 0 AND "feeCents" >= 0 AND "points" >= 0 AND ("state" = 'released') = ("releasedAt" IS NOT NULL) AND ("state" <> 'used' OR "usedAt" IS NOT NULL)
  AND CASE "kind" WHEN 'manual' THEN "offerId" IS NULL AND length(btrim("reason")) > 0 WHEN 'coupon' THEN num_nonnulls("offerId", "offerVersion", "couponId") = 3 ELSE num_nonnulls("offerId", "offerVersion") = 2 END
);
-- The same offer, coupon and grant hold one place on an order, and a grant is spent once.
CREATE UNIQUE INDEX "one_benefit_per_order" ON "BenefitUse" ("orderId", "kind", coalesce("offerId", 0)) WHERE "state" <> 'released';
CREATE UNIQUE INDEX "one_use_per_grant" ON "BenefitUse" ("grantId") WHERE "state" <> 'released' AND "grantId" IS NOT NULL;
ALTER TABLE "WalletEntry" ADD CONSTRAINT "valid_wallet_entry" CHECK (
  "amount" <> 0 AND ("amount" > 0 OR "expiresOn" IS NULL)
  AND ("kind" NOT IN ('redeem', 'expire', 'reversal') OR "amount" < 0) AND ("kind" NOT IN ('earn', 'bonus', 'welcome', 'birthday', 'referral', 'opening', 'restore') OR "amount" > 0)
  AND ("kind" NOT IN ('adjustment', 'opening') OR length(btrim("reason")) > 0)
);
ALTER TABLE "WalletSplit" ADD CONSTRAINT "valid_split" CHECK ("amount" > 0 AND "outId" <> "lotId");
ALTER TABLE "Referral" ADD CONSTRAINT "valid_referral" CHECK ("referrerId" <> "referredId");
ALTER TABLE "ReviewItem" ADD CONSTRAINT "valid_review" CHECK (num_nonnulls("closedAt", "closedBy") IN (0, 2));
INSERT INTO "CrmSettings" ("id") VALUES (1);
COMMIT;
