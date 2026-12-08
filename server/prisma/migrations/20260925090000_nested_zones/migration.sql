-- Zones imbriquées : une zone peut en contenir d'autres (un datacenter contient ses VLAN, un
-- cloud ses comptes). Le rattachement est facultatif — une zone sans parent reste à la racine.
--
-- `ON DELETE SET NULL` : supprimer une zone parente ne doit pas emporter ses enfants, qui
-- décrivent une installation réelle. Ils remontent simplement à la racine, comme un système
-- dont la zone disparaît repasse « hors zone ».
ALTER TABLE "zones" ADD COLUMN "parent_id" TEXT REFERENCES "zones" ("id") ON DELETE SET NULL;

CREATE INDEX "zones_parent_id_idx" ON "zones"("parent_id");
