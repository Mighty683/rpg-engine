import { and, asc, desc, eq, exists, sql } from "drizzle-orm";
import type { Database } from "../../database/types.ts";
import { transaction } from "../../database/transaction.ts";
import { gameNoteEntries, gameNotePassages } from "./schema.ts";
import type { NoteIndexingEntry, NoteIndexingStore, NotePassageRecord } from "./types.ts";

/**
 * Passage persistence for the game notes semantic index. The store owns the
 * fingerprint gate: a passage set is only written while the entry's current
 * text fingerprint matches the snapshot the passages were generated from,
 * and the whole replacement is one transaction (DELETE + INSERT), so
 * readers never observe a partial set and superseded text is never returned.
 */

/** Legacy Mistral passages stored a bare text fingerprint. Scope new spaces to avoid comparing incompatible vectors. */
export function passageFingerprintSuffix(embeddingSpace?: string) {
  return !embeddingSpace || embeddingSpace === "mistral:mistral-embed" ? "" : `:${embeddingSpace}`;
}

/** Creates the transaction-aware passage store backing the indexing scheduler. */
export function createNotePassageStore(
  database: Database,
  embeddingSpace?: string,
): NoteIndexingStore {
  const suffix = passageFingerprintSuffix(embeddingSpace);
  const indexed = exists(
    database
      .select({ one: sql`1` })
      .from(gameNotePassages)
      .where(
        and(
          eq(gameNotePassages.gameId, gameNoteEntries.gameId),
          eq(gameNotePassages.entryId, gameNoteEntries.id),
          eq(
            gameNotePassages.textFingerprint,
            sql`${gameNoteEntries.textFingerprint} || ${suffix}`,
          ),
        ),
      ),
  );
  async function findEntry(gameId: string, entryId: string): Promise<NoteIndexingEntry | null> {
    const [row] = await database
      .select({
        title: gameNoteEntries.title,
        content: gameNoteEntries.content,
        textFingerprint: gameNoteEntries.textFingerprint,
        indexed,
      })
      .from(gameNoteEntries)
      .where(and(eq(gameNoteEntries.gameId, gameId), eq(gameNoteEntries.id, entryId)));
    if (!row) return null;
    return { gameId, entryId, ...row, indexed: Boolean(row.indexed) };
  }

  async function replacePassages(
    gameId: string,
    entryId: string,
    textFingerprint: string,
    passages: NotePassageRecord[],
  ) {
    return transaction(database, async (tx) => {
      const [entry] = await tx
        .select({ textFingerprint: gameNoteEntries.textFingerprint })
        .from(gameNoteEntries)
        .where(and(eq(gameNoteEntries.gameId, gameId), eq(gameNoteEntries.id, entryId)));
      if (!entry || entry.textFingerprint !== textFingerprint) return false;
      await tx
        .delete(gameNotePassages)
        .where(and(eq(gameNotePassages.gameId, gameId), eq(gameNotePassages.entryId, entryId)));
      for (const passage of passages) {
        await tx.insert(gameNotePassages).values({
          gameId,
          entryId,
          ordinal: passage.ordinal,
          textFingerprint: textFingerprint + suffix,
          passageText: passage.text,
          embedding: passage.embedding,
        });
      }
      return true;
    });
  }

  async function findEntriesNeedingIndexing() {
    return database
      .select({ gameId: gameNoteEntries.gameId, entryId: gameNoteEntries.id })
      .from(gameNoteEntries)
      .where(sql`NOT ${indexed}`)
      .orderBy(desc(gameNoteEntries.updatedAt), asc(gameNoteEntries.id));
  }

  return { findEntry, replacePassages, findEntriesNeedingIndexing };
}
