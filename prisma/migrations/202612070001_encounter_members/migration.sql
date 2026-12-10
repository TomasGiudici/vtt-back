BEGIN;
CREATE TABLE public."EncounterMember" (
  "encounterId" uuid NOT NULL REFERENCES public."Encounter"(id) ON UPDATE CASCADE ON DELETE CASCADE,
  "userId" uuid NOT NULL REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE,
  role public."CampaignRole" NOT NULL,
  PRIMARY KEY ("encounterId", "userId")
);
CREATE INDEX "EncounterMember_userId_idx" ON public."EncounterMember" ("userId");
ALTER TABLE public."EncounterMember" ENABLE ROW LEVEL SECURITY;
INSERT INTO public."EncounterMember" ("encounterId","userId",role)
SELECT e.id,c."ownerId",'DM' FROM public."Encounter" e JOIN public."Campaign" c ON e."campaignId"=c.id;
COMMIT;
