ALTER TABLE public."Encounter"
  DROP CONSTRAINT "Encounter_mapId_fkey",
  ADD CONSTRAINT "Encounter_mapId_fkey" FOREIGN KEY ("mapId")
  REFERENCES public."Map" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
