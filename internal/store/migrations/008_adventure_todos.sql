-- Adventures (M22): a to-do list on each idea ("find a teacher", "buy used gear", "rent the beach house by May").
CREATE TABLE IF NOT EXISTS "AdventureTodos" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_AdventureTodos" PRIMARY KEY AUTOINCREMENT,
    "IdeaId" INTEGER NOT NULL CONSTRAINT "FK_AdventureTodos_AdventureIdeas" REFERENCES "AdventureIdeas" ("Id") ON DELETE CASCADE,
    "Text" TEXT NOT NULL,
    "Notes" TEXT NOT NULL DEFAULT '',
    -- Optional, YYYY-MM-DD in the owner's time zone.
    "Due" TEXT NOT NULL DEFAULT '',
    "Done" INTEGER NOT NULL DEFAULT 0,
    -- Order within the idea's list, smallest first.
    "Position" INTEGER NOT NULL DEFAULT 0,
    -- manual | suggested (by the bot, M23)
    "Source" TEXT NOT NULL DEFAULT 'manual',
    "CreatedAt" TEXT NOT NULL,
    "DoneAt" TEXT NULL,
    -- The day the due-date reminder went out (M23), so it goes once.
    "RemindedOn" TEXT NULL
);

CREATE INDEX IF NOT EXISTS "IX_AdventureTodos_IdeaId" ON "AdventureTodos" ("IdeaId", "Done", "Position");
