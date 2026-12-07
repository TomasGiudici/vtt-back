-- Inicialización alternativa desde SQL Editor. Aplicar una sola vez en un esquema sin estas tablas.
BEGIN;

CREATE TYPE public."CampaignRole" AS ENUM ('DM', 'PLAYER');
CREATE TYPE public."AssetKind" AS ENUM ('PORTRAIT', 'PDF', 'MAP');
CREATE TYPE public."Faction" AS ENUM ('player', 'ally', 'enemy');

CREATE TABLE public."User" (
  "id" UUID NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id"),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE public."Campaign" (
  "id" UUID NOT NULL,
  CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id"),
  "name" TEXT NOT NULL,
  "ownerId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE public."CampaignMember" (
  "campaignId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "role" public."CampaignRole" NOT NULL DEFAULT 'PLAYER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CampaignMember_pkey" PRIMARY KEY ("campaignId", "userId")
);

CREATE TABLE public."StoredAsset" (
  "id" UUID NOT NULL,
  CONSTRAINT "StoredAsset_pkey" PRIMARY KEY ("id"),
  "ownerId" UUID NOT NULL,
  "kind" public."AssetKind" NOT NULL,
  "path" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL,
  "ready" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE public."Character" (
  "id" UUID NOT NULL,
  CONSTRAINT "Character_pkey" PRIMARY KEY ("id"),
  "ownerId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "imageId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE public."CharacterSheet" (
  "characterId" UUID NOT NULL,
  CONSTRAINT "CharacterSheet_pkey" PRIMARY KEY ("characterId"),
  "pdfId" UUID NOT NULL,
  "fields" JSONB NOT NULL,
  "values" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE public."Map" (
  "id" UUID NOT NULL,
  CONSTRAINT "Map_pkey" PRIMARY KEY ("id"),
  "campaignId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "imageId" UUID NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "feetPerPixel" DOUBLE PRECISION NOT NULL DEFAULT 0.078125,
  "grid" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE public."Encounter" (
  "id" UUID NOT NULL,
  CONSTRAINT "Encounter_pkey" PRIMARY KEY ("id"),
  "campaignId" UUID NOT NULL,
  "mapId" UUID,
  "name" TEXT NOT NULL,
  "feetPerPixel" DOUBLE PRECISION NOT NULL DEFAULT 0.078125,
  "grid" JSONB,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE public."Token" (
  "id" UUID NOT NULL,
  "encounterId" UUID NOT NULL,
  "characterId" UUID,
  "imageId" UUID,
  "bundledIcon" TEXT,
  "name" TEXT NOT NULL,
  "faction" public."Faction" NOT NULL,
  "speed" DOUBLE PRECISION NOT NULL,
  "sizePx" DOUBLE PRECISION NOT NULL,
  "x" DOUBLE PRECISION NOT NULL,
  "y" DOUBLE PRECISION NOT NULL,
  "movementSpent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "sortOrder" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Token_pkey" PRIMARY KEY ("encounterId", "id")
);

CREATE INDEX "Campaign_ownerId_idx" ON public."Campaign" ("ownerId");
CREATE INDEX "CampaignMember_userId_idx" ON public."CampaignMember" ("userId");
CREATE UNIQUE INDEX "StoredAsset_path_key" ON public."StoredAsset" ("path");
CREATE INDEX "StoredAsset_ownerId_kind_idx" ON public."StoredAsset" ("ownerId", "kind");
CREATE INDEX "StoredAsset_updatedAt_idx" ON public."StoredAsset" ("updatedAt");
CREATE INDEX "Character_ownerId_createdAt_idx" ON public."Character" ("ownerId", "createdAt");
CREATE INDEX "Character_imageId_idx" ON public."Character" ("imageId");
CREATE INDEX "CharacterSheet_pdfId_idx" ON public."CharacterSheet" ("pdfId");
CREATE INDEX "Map_campaignId_createdAt_idx" ON public."Map" ("campaignId", "createdAt");
CREATE INDEX "Map_imageId_idx" ON public."Map" ("imageId");
CREATE INDEX "Encounter_campaignId_createdAt_idx" ON public."Encounter" ("campaignId", "createdAt");
CREATE INDEX "Encounter_mapId_idx" ON public."Encounter" ("mapId");
CREATE INDEX "Token_characterId_idx" ON public."Token" ("characterId");
CREATE INDEX "Token_imageId_idx" ON public."Token" ("imageId");

ALTER TABLE public."Campaign" ADD CONSTRAINT "Campaign_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public."User" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."CampaignMember" ADD CONSTRAINT "CampaignMember_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES public."Campaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."CampaignMember" ADD CONSTRAINT "CampaignMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."StoredAsset" ADD CONSTRAINT "StoredAsset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public."User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."Character" ADD CONSTRAINT "Character_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public."User" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."Character" ADD CONSTRAINT "Character_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES public."StoredAsset" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."CharacterSheet" ADD CONSTRAINT "CharacterSheet_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES public."Character" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."CharacterSheet" ADD CONSTRAINT "CharacterSheet_pdfId_fkey" FOREIGN KEY ("pdfId") REFERENCES public."StoredAsset" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."Map" ADD CONSTRAINT "Map_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES public."Campaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."Map" ADD CONSTRAINT "Map_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES public."StoredAsset" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."Encounter" ADD CONSTRAINT "Encounter_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES public."Campaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."Encounter" ADD CONSTRAINT "Encounter_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES public."Map" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE public."Token" ADD CONSTRAINT "Token_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES public."Encounter" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE public."Token" ADD CONSTRAINT "Token_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES public."Character" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE public."Token" ADD CONSTRAINT "Token_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES public."StoredAsset" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."Map" ADD CONSTRAINT "Map_dimensions_check" CHECK ("width" > 0 AND "height" > 0 AND "feetPerPixel" > 0);
ALTER TABLE public."Encounter" ADD CONSTRAINT "Encounter_scale_check" CHECK ("feetPerPixel" > 0 AND "revision" >= 0);
ALTER TABLE public."CharacterSheet" ADD CONSTRAINT "CharacterSheet_revision_check" CHECK ("revision" >= 0);
ALTER TABLE public."Token" ADD CONSTRAINT "Token_movement_check" CHECK ("speed" BETWEEN 0 AND 1000 AND "movementSpent" BETWEEN 0 AND 1000 AND "sizePx" > 0);
ALTER TABLE public."StoredAsset" ADD CONSTRAINT "StoredAsset_bytes_check" CHECK ("bytes" > 0);

ALTER TABLE public."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Campaign" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CampaignMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."StoredAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Character" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CharacterSheet" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Map" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Encounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Token" ENABLE ROW LEVEL SECURITY;

-- NestJS accede por PostgreSQL. No hay acceso directo a estas tablas desde PostgREST.
REVOKE ALL ON TABLE public."User", public."Campaign", public."CampaignMember", public."StoredAsset", public."Character", public."CharacterSheet", public."Map", public."Encounter", public."Token" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public."User", public."Campaign", public."CampaignMember", public."StoredAsset", public."Character", public."CharacterSheet", public."Map", public."Encounter", public."Token" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public."User", public."Campaign", public."CampaignMember", public."StoredAsset", public."Character", public."CharacterSheet", public."Map", public."Encounter", public."Token" FROM authenticated;
  END IF;
END
$$;

COMMIT;
