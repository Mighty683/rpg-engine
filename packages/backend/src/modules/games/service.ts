import type { GameAccessService } from "./types.ts";
import type {
  GameRow,
  GameAccessRepository,
  GameActor,
  GameAccess,
  DatabaseExecutor,
  GmGamePage,
  GmGamesCursor,
} from "./types.ts";
import { randomUUID } from "node:crypto";
import type { Database, DatabaseTransaction } from "../../database/types.ts";
import { and, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import { games, players } from "../../database/schema.ts";
import { findSystem } from "../rpg-systems/catalog.ts";

function presentGame(row: GameRow) {
  const system = findSystem(row.systemId);
  if (!system) throw new Error("Saved game references an unknown RPG system");
  return { id: row.id, name: row.name, system, createdAt: row.createdAt.toISOString() };
}

export async function resolveGameAccess(
  repository: GameAccessRepository,
  actor: GameActor,
  gameId: string,
): Promise<GameAccess | null> {
  const entry = await repository.findGameAccess(gameId, actor.accountId);
  if (!entry) return null;
  if (entry.gmAccountId === actor.accountId) return { role: "GM", membershipId: null };
  return entry.membershipId ? { role: "Player", membershipId: entry.membershipId } : null;
}

/** Resolves game authority from current database state, never from request fields. */
export async function gameAccess(
  db: DatabaseExecutor,
  actor: GameActor,
  gameId: string,
): Promise<GameAccess | null> {
  return resolveGameAccess(
    {
      async findGameAccess(id, accountId) {
        const [entry] = await db
          .select({ gmAccountId: games.gmAccountId, membershipId: players.id })
          .from(games)
          .leftJoin(
            players,
            and(
              eq(players.gameId, games.id),
              eq(players.accountId, accountId),
              eq(players.removed, false),
            ),
          )
          .where(and(eq(games.id, id), eq(games.systemId, "fabula-ultima")));
        return entry ?? null;
      },
    },
    actor,
    gameId,
  );
}

/** Serializes mutations and reloads access after acquiring the game lock. */
async function lockGame(db: DatabaseTransaction, actor: GameActor, gameId: string) {
  await db.select({ id: games.id }).from(games).where(eq(games.id, gameId)).for("update");
  const access = await gameAccess(db, actor, gameId);
  if (!access) throw Object.assign(new Error("not_found"), { code: "not_found" });
  return access;
}

/** Binds authorization to the executor for the current transaction. */
export function createGameAccessService(db: DatabaseTransaction): GameAccessService {
  return {
    gameAccess: (actor: GameActor, gameId: string) => gameAccess(db, actor, gameId),
    lockGame: (actor: GameActor, gameId: string) => lockGame(db, actor, gameId),
  };
}

const gameFields = {
  id: games.id,
  name: games.name,
  systemId: games.systemId,
  createdAt: games.createdAt,
};

function actorGames(database: Database, actor: GameActor) {
  return database
    .select({
      ...gameFields,
      role: sql<
        "GM" | "Player"
      >`CASE WHEN ${games.gmAccountId}=${actor.accountId} THEN 'GM' ELSE 'Player' END`,
    })
    .from(games)
    .leftJoin(
      players,
      and(
        eq(players.gameId, games.id),
        eq(players.accountId, actor.accountId),
        eq(players.removed, false),
      ),
    );
}

export async function listActorGames(database: Database, actor: GameActor) {
  const result = await actorGames(database, actor)
    .where(
      and(
        eq(games.systemId, "fabula-ultima"),
        or(eq(games.gmAccountId, actor.accountId), isNotNull(players.id)),
      ),
    )
    .orderBy(desc(games.createdAt), desc(games.id));
  return result.map((entry) => ({ ...presentGame(entry), role: entry.role }));
}

/** Page current GM games with PostgreSQL timestamp precision at the cursor boundary. */
export async function listGmGames(
  database: Database,
  actor: GameActor,
  cursor: GmGamesCursor | null,
): Promise<GmGamePage> {
  const pageSize = 50;
  const rows = await database
    .select({
      ...gameFields,
      cursorCreatedAt: sql<string>`to_char(${games.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(games)
    .where(
      and(
        eq(games.systemId, "fabula-ultima"),
        eq(games.gmAccountId, actor.accountId),
        cursor
          ? sql`(${games.createdAt}, ${games.id}) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(games.createdAt), desc(games.id))
    .limit(pageSize + 1);
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    games: page.map((row) => ({ ...presentGame(row), role: "GM" })),
    next: rows.length > pageSize && last ? { createdAt: last.cursorCreatedAt, id: last.id } : null,
  };
}

export async function getActorGame(database: Database, actor: GameActor, gameId: string) {
  const [entry] = await actorGames(database, actor).where(
    and(
      eq(games.id, gameId),
      eq(games.systemId, "fabula-ultima"),
      or(eq(games.gmAccountId, actor.accountId), isNotNull(players.id)),
    ),
  );
  return entry ? { ...presentGame(entry), role: entry.role } : null;
}

export async function createActorGame(
  database: Database,
  actor: GameActor,
  name: string,
  systemId: string,
) {
  const [result] = await database
    .insert(games)
    .values({ id: randomUUID(), name, systemId, gmAccountId: actor.accountId })
    .returning(gameFields);
  return { ...presentGame(result!), role: "GM" as const };
}
