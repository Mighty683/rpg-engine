import { describe, expect, it, vi } from "vite-plus/test";
import type { AgentToolContext } from "../modules/agent/types.ts";
import type { CharacterRecord } from "../modules/characters/types.ts";
import { defaultSheet, preview } from "../modules/fabula/rules.ts";
import { compileObjectSchema } from "../shared/validation/parse.ts";
import { createAgentReads } from "./agent-reads.ts";
import type { GameNotesRetrieval } from "../modules/game-notes/types.ts";

const gameId = "9e64d5c8-2f9b-470d-a7f0-715c0ee265e8";
const entryId = "6b8d3f79-9e62-42d5-9d44-16a171522b41";
const actor = { accountId: "a".repeat(36), sessionId: "b".repeat(36) };
const signal = new AbortController().signal;

function reads() {
  return {
    search: vi.fn<GameNotesRetrieval["search"]>(async (_actor, _gameId, _input) => ({
      matches: [{ entryId, title: "Compass cache", excerpt: "silver compass", source: "literal" }],
      semanticStatus: "ready",
    })),
    read: vi.fn<GameNotesRetrieval["read"]>(async (_actor, _gameId, entryIds) => ({
      entries: entryIds.map((id) => ({
        entryId: id,
        title: "Compass cache",
        text: "The ferryman keeps a silver compass.",
        updatedAt: "2026-11-20T10:00:00.000Z",
      })),
      missingEntryIds: [],
    })),
  } satisfies GameNotesRetrieval;
}

function toolsWith(notes: ReturnType<typeof reads>, overrides: object = {}) {
  const context = {
    actor,
    gameId,
    reauthorize: vi.fn(async () => {}),
    signal,
    message: "ignored",
    characters: {},
    npcs: {},
    throws: {},
    notes,
    table: { party: [], npcs: [] },
    visibleThrows: vi.fn(async () => []),
    ...overrides,
  } as unknown as AgentToolContext;
  const tools = createAgentReads(context);
  return { tools, find: (name: string) => tools.find((tool) => tool.name === name)! };
}

describe("agent read tools", () => {
  it("reads calculated character stats and progression and exposes the complete saved sheet", async () => {
    const sheet = defaultSheet("Nera Vale");
    sheet.resources.hp = 45;
    sheet.overrides.maxHp = 40;
    sheet.overrides.initiative = 0;
    sheet.equipment = [
      {
        id: entryId,
        kind: "armor",
        name: "Roadwarden coat",
        notes: "",
        priceZenit: 1,
        equipped: true,
        fixedDefense: null,
        defenseBonus: 0,
        magicDefenseBonus: 0,
        initiativeModifier: 3,
      },
    ];
    const derived = preview(sheet, [{ stat: "defense", value: 2 }]);
    const record = {
      id: entryId,
      playerId: null,
      name: sheet.name,
      level: sheet.level,
      createdAt: "2026-11-20T10:00:00.000Z",
      updatedAt: "2026-11-20T10:00:00.000Z",
      revision: 1,
      systemId: "fabula-ultima",
      sheet,
      derived,
      canEdit: true,
      progression: {
        experience: { current: 10, total: 60 },
        classLevels: [{ gameClassId: gameId, level: 5 }],
        skillRanks: [{ skillId: entryId, rank: 1 }],
      },
    } satisfies CharacterRecord;
    const classSummary = [{ name: "Lantern Guard", level: 5 }];
    const learnedSkills = [{ name: "Watchful", description: "Stay alert.", rank: 1, benefits: [] }];
    const getWorkspaceCharacter = vi.fn(async () => record);
    const readLearnedSkills = vi.fn(async () => learnedSkills);
    const { find } = toolsWith(reads(), {
      characters: { getWorkspaceCharacter, learnedSkills: readLearnedSkills },
      table: { party: [{ id: entryId, name: sheet.name, classSummary }], npcs: [] },
    });
    const tool = find("read_character");
    const stats = await tool.execute({ id: sheet.name, sections: ["stats"] });

    expect(getWorkspaceCharacter).toHaveBeenCalledWith(actor, gameId, entryId);
    expect(readLearnedSkills).not.toHaveBeenCalled();
    expect(stats.data).toMatchObject({
      resources: { hp: 45 },
      maxima: { hp: 40, mp: 45, ip: 6 },
      defense: 10,
      magicDefense: 10,
      initiative: 0,
      defenseBreakdown: { initiative: { calculated: 3 } },
      overrides: sheet.overrides,
      classSummary,
      progression: record.progression,
    });

    const fullInput = { id: entryId, sections: ["full"] };
    expect(compileObjectSchema(tool.parameters)(fullInput)).toBe(true);
    const full = await tool.execute(fullInput);
    expect(readLearnedSkills).toHaveBeenCalledWith(actor, gameId, entryId);
    expect(full.data).toMatchObject({
      ...record,
      defense: 10,
      magicDefense: 10,
      initiative: 0,
      classSummary,
      learnedSkills,
    });
  });

  it("registers both note tools with strict object schemas", () => {
    const { find } = toolsWith(reads());
    const search = find("search_notes");
    const read = find("get_notes");
    expect(search.parameters).toMatchObject({
      additionalProperties: false,
      required: ["query"],
    });
    expect(read.parameters).toMatchObject({
      additionalProperties: false,
      required: ["entryIds"],
    });
    const validateSearch = compileObjectSchema(search.parameters);
    expect(validateSearch({ query: "compass", limit: 10 })).toBe(true);
    expect(validateSearch({ query: "compass", limit: 11 })).toBe(false);
    expect(validateSearch({ query: 5 })).toBe(false);
    expect(validateSearch({ query: "compass", extra: "no" })).toBe(false);
    expect(validateSearch({})).toBe(false);
    const validateRead = compileObjectSchema(read.parameters);
    expect(validateRead({ entryIds: [entryId, entryId] })).toBe(false);
    expect(validateRead({ entryIds: [entryId, entryId, entryId, entryId] })).toBe(false);
    expect(validateRead({ entryIds: [] })).toBe(false);
    expect(validateRead({ entryIds: [entryId, "nope"] })).toBe(false);
    expect(validateRead({ entryIds: entryId })).toBe(false);
  });

  it("forwards validated search input and never repeats note text in the label", async () => {
    const notes = reads();
    const { find } = toolsWith(notes);
    const result = await find("search_notes")!.execute({ query: "  compass  ", limit: 4 });
    expect(notes.search).toHaveBeenCalledWith(actor, gameId, { text: "compass", limit: 4 }, signal);
    expect(result.label).toBe("Searched the GM’s notes");
    expect(result.label).not.toContain("compass");
    expect(result.data).toMatchObject({ semanticStatus: "ready" });
  });

  it("rejects invalid search and read inputs as tool argument failures", async () => {
    const notes = reads();
    const { find } = toolsWith(notes);
    await expect(find("search_notes")!.execute({ query: "   " })).rejects.toMatchObject({
      code: "agent_failed",
      reason: "invalid_tool_arguments",
    });
    await expect(find("search_notes")!.execute({ query: "x", limit: 0 })).rejects.toMatchObject({
      reason: "invalid_tool_arguments",
    });
    await expect(find("get_notes")!.execute({ entryIds: [] })).rejects.toMatchObject({
      reason: "invalid_tool_arguments",
    });
    expect(notes.search).not.toHaveBeenCalled();
    expect(notes.read).not.toHaveBeenCalled();
  });

  it("reads entries by ID in request order with a fixed label", async () => {
    const notes = reads();
    const { find } = toolsWith(notes);
    const result = await find("get_notes")!.execute({ entryIds: [entryId] });
    expect(notes.read).toHaveBeenCalledWith(actor, gameId, [entryId]);
    expect(result).toMatchObject({
      label: "Read saved note entries",
      data: {
        entries: [
          {
            entryId,
            title: "Compass cache",
            text: "The ferryman keeps a silver compass.",
            updatedAt: "2026-11-20T10:00:00.000Z",
          },
        ],
        missingEntryIds: [],
      },
    });
  });
});
