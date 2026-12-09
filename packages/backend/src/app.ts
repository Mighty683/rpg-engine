import { createMcpReadTools } from "./application/mcp-tools.ts";
import { createMcpActionTools, createMcpApprovalTools } from "./application/mcp-actions.ts";
import { createGameActionApplier } from "./application/game-action.ts";
import { createAgentAutoApproval } from "./application/agent-auto-approval.ts";
import { createMcpRoute } from "./modules/mcp/controller.ts";
import { createMcpProposalService, scheduleMcpProposalExpiry } from "./modules/mcp/proposals.ts";
import { noteEmbeddingDimensions } from "./modules/game-notes/passages.ts";
import { parseCreateRequest } from "./modules/throws/contract.ts";
import { agentEditTools, createEditTools } from "./application/agent-edits.ts";
import { createRollTool, createRollTools } from "./application/agent-rolls.ts";
import { createAgentRuntime } from "./application/agent-turn.ts";
import { createMistralProvider, createOpenAIProvider } from "./modules/agent/chat-completions.ts";
import { createMistralEmbeddings, createOpenAIEmbeddings } from "./modules/agent/embeddings.ts";
import { agentController, disabledAgent } from "./modules/agent/controller.ts";
import { createAgentHistory } from "./modules/agent/history.ts";
import { createGameClassEdits } from "./application/game-class-edits.ts";
import { createGameClassStore } from "./modules/class-catalog/repository.ts";
import { createClassProgressionStore } from "./modules/characters/class-progression-store.ts";
import {
  classLibraryController,
  gameClassesController,
} from "./modules/class-catalog/controller.ts";
import { createClassCatalogService } from "./modules/class-catalog/service.ts";
import {
  createCharacterRollReader,
  requireActiveCharacter,
} from "./modules/characters/roll-reader.ts";
import { createNpcRollReader } from "./modules/npcs/roll-reader.ts";
import { createOwnershipWorkflows } from "./application/ownership.ts";
import { createCharacterOwnership } from "./modules/characters/ownership.ts";
import { createMembershipOwnership } from "./modules/players/ownership.ts";
import { createInvitationOwnership } from "./modules/invitations/ownership.ts";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { createCsrfProtection } from "./modules/auth/csrf.ts";
import { PostgresRateStore, authenticationLimiters } from "./modules/auth/rate-limit.ts";
import { Application } from "arrow-express";
import { mountRoutes } from "./shared/http/routes.ts";
import { errorBoundary, requestIdentity } from "./shared/http/error-boundary.ts";
import { mutationLimiter } from "./shared/http/mutation-limit.ts";
import type { Database } from "./database/types.ts";
import { createGameEvents, eventStreamOptions } from "./modules/events/streams.ts";
import { createSessionService } from "./modules/auth/sessions.ts";
import { createAuthService } from "./modules/auth/factory.ts";
import { createApprovalPreferences } from "./modules/auth/approval-preferences.ts";
import { approvalPreferencesController } from "./modules/auth/approval-preferences-controller.ts";
import { createGameAccessService } from "./modules/games/service.ts";
import { createGamesService } from "./modules/games/factory.ts";
import { createCharactersService } from "./modules/characters/factory.ts";
import { applyNpcProfileChanges, createNpcsService } from "./modules/npcs/service.ts";
import { updateWorkspaceCharacterInTransaction } from "./modules/characters/workspace-service.ts";
import { npcsController } from "./modules/npcs/controller.ts";
import { createGameNotesService } from "./modules/game-notes/service.ts";
import { gameNotesController } from "./modules/game-notes/controller.ts";
import { createNoteIndexingScheduler } from "./modules/game-notes/indexer.ts";
import { createNotePassageStore } from "./modules/game-notes/passage-store.ts";
import { createGameNotesRetrieval } from "./modules/game-notes/retrieval.ts";
import { createThrowsService } from "./modules/throws/factory.ts";
import {
  createThrowInTransaction,
  requirePreparedThrowVisibility,
} from "./modules/throws/service.ts";
import type { ThrowReaderFactory } from "./modules/throws/types.ts";
import { createMembershipsService } from "./modules/players/factory.ts";
import { createInvitationsService } from "./modules/invitations/factory.ts";
import { createConfiguration, validateConfiguration } from "./config.ts";
import type { Configuration, ApplicationOptions, ApplicationRuntime } from "./types.ts";
import { gamesController } from "./modules/games/controller.ts";
import { rpgSystemsController } from "./modules/rpg-systems/controller.ts";
import { authController } from "./modules/auth/controller.ts";
import { charactersController } from "./modules/characters/controller.ts";
import { gameEventsController } from "./modules/events/controller.ts";
import {
  membershipsController,
  activeSelectionController,
} from "./modules/players/membership-controller.ts";
import {
  gameInvitationsController,
  invitationController,
} from "./modules/invitations/controller.ts";
import { partyController } from "./modules/characters/party-controller.ts";
import { throwsController } from "./modules/throws/controller.ts";
import { mountApiDocumentation } from "./openapi.ts";
import { accountKeysController } from "./modules/account-keys/controller.ts";
import { createMcpKeyService } from "./modules/account-keys/service.ts";

export function createApp(
  database: Database,
  config: Configuration = createConfiguration(),
  options: ApplicationOptions = {},
) {
  return createApplication(database, config, options).app;
}

export function createApplication(
  database: Database,
  config: Configuration = createConfiguration(),
  options: ApplicationOptions = {},
): ApplicationRuntime {
  validateConfiguration(config);
  const streamOptions = eventStreamOptions(options.eventStreams);
  const { issueCsrfToken, csrfProtection, invalidCsrfTokenError } = createCsrfProtection(config);
  const app = express();
  if (config.trustedProxies.length) app.set("trust proxy", config.trustedProxies);
  app.use(requestIdentity);
  app.use(helmet());
  if (config.development) mountApiDocumentation(app);
  app.use(cookieParser());
  app.use(express.json({ limit: "96kb" }));
  const events = createGameEvents(streamOptions);
  const sessions = createSessionService(database);
  const auth = createAuthService(database, config, events, sessions);
  const approvalPreferences = createApprovalPreferences(database);
  const mcpKeys = createMcpKeyService(database);
  const games = createGamesService(database);
  const classCatalog = createClassCatalogService({
    database,
    gameAccessFor: createGameAccessService,
    events,
  });
  const classEdits = createGameClassEdits({
    database,
    events,
    gameAccessFor: createGameAccessService,
    classesFor: createGameClassStore,
    progressionFor: createClassProgressionStore,
  });
  const ownership = createOwnershipWorkflows({
    database,
    events,
    gameAccessFor: createGameAccessService,
    storesFor: (tx) => ({
      characters: createCharacterOwnership(tx),
      memberships: createMembershipOwnership(tx),
      invitations: createInvitationOwnership(tx),
    }),
  });
  const characters = createCharactersService(
    database,
    events,
    createGameAccessService,
    ownership.assignCharacter,
    createMembershipOwnership,
  );
  const npcs = createNpcsService({ database, events, gameAccessFor: createGameAccessService });
  const agentConfig = config.agent?.enabled ? config.agent : undefined;
  const noteEmbeddings =
    options.noteEmbeddings ??
    (agentConfig?.apiKey
      ? agentConfig.provider === "openai"
        ? createOpenAIEmbeddings(
            agentConfig.embeddingModel,
            agentConfig.apiKey,
            noteEmbeddingDimensions,
          )
        : createMistralEmbeddings(agentConfig.embeddingModel, agentConfig.apiKey)
      : null);
  const embeddingSpace =
    agentConfig && !options.noteEmbeddings
      ? `${agentConfig.provider}:${agentConfig.embeddingModel}`
      : undefined;
  const noteIndexing = noteEmbeddings
    ? createNoteIndexingScheduler(createNotePassageStore(database, embeddingSpace), noteEmbeddings)
    : null;
  const gameNotes = createGameNotesService({
    database,
    gameAccessFor: createGameAccessService,
    onTextCommitted: noteIndexing
      ? (gameId, entryId) => noteIndexing.schedule(gameId, entryId)
      : undefined,
  });
  const gameNotesRetrieval = createGameNotesRetrieval({
    database,
    gameAccessFor: createGameAccessService,
    embeddings: noteEmbeddings,
    embeddingSpace,
  });
  const readersFor: ThrowReaderFactory = (tx) => ({
    characters: createCharacterRollReader(tx),
    npcs: createNpcRollReader(tx),
  });
  const throws = createThrowsService(database, events, createGameAccessService, readersFor);
  const memberships = createMembershipsService(
    database,
    events,
    createGameAccessService,
    ownership.setMemberRemoved,
  );
  const invitations = createInvitationsService(
    database,
    config,
    createGameAccessService,
    ownership.acceptInvitation,
  );
  const agentHistory = createAgentHistory(database, createGameAccessService);
  const provider =
    options.agentProvider ??
    (agentConfig?.apiKey
      ? agentConfig.provider === "openai"
        ? createOpenAIProvider(agentConfig.model, agentConfig.apiKey)
        : createMistralProvider(agentConfig.model, agentConfig.apiKey)
      : undefined);
  const agentRate = new PostgresRateStore(database, "agent-turns");
  agentRate.init({ windowMs: 60_000 });
  const shutdown = new AbortController();
  const rollTools = createRollTools(parseCreateRequest);
  const applyGameAction = createGameActionApplier({
    async roll(scope, access, actor, gameId, input) {
      await requirePreparedThrowVisibility(readersFor(scope.tx).npcs, gameId, input);
      return (
        await createThrowInTransaction({ readersFor, events }, scope, access, actor, gameId, input)
      ).record;
    },
    async editCharacter(scope, access, gameId, { characterId, expectedRevision, changes }) {
      await requireActiveCharacter(scope.tx, gameId, characterId);
      return (
        await updateWorkspaceCharacterInTransaction(
          events,
          scope,
          access,
          gameId,
          characterId,
          expectedRevision,
          changes,
        )
      ).revision;
    },
    editNpc: (scope, gameId, { npcId, expectedRevision, changes }) =>
      applyNpcProfileChanges(scope, events, gameId, npcId, expectedRevision, changes),
  });
  const agent = provider
    ? createAgentRuntime({
        characters,
        npcs,
        throws,
        notes: gameNotesRetrieval,
        history: agentHistory,
        autoApproval: createAgentAutoApproval({
          database,
          gameAccessFor: createGameAccessService,
          preferencesFor: createApprovalPreferences,
          applyAction: applyGameAction,
          history: agentHistory,
        }),
        provider,
        proposals: (context) => [...rollTools(context), ...createEditTools(context)],
        shutdown: shutdown.signal,
        countTurn: (id) => agentRate.increment(id),
      })
    : disabledAgent;
  if (noteIndexing)
    noteIndexing.sweep().catch(() => console.warn("Game notes startup sweep failed"));
  const proposals = createMcpProposalService(
    database,
    createGameAccessService,
    applyGameAction,
    createApprovalPreferences,
  );
  const stopProposalExpiry = scheduleMcpProposalExpiry(proposals);
  const mcpAccess = { games, characters, npcs, throws, notes: gameNotesRetrieval };
  const mcp = createMcpRoute({
    tools: [
      ...createMcpReadTools(mcpAccess),
      ...createMcpApprovalTools(proposals),
      ...createMcpActionTools({ ...mcpAccess, proposals }, [
        createRollTool(parseCreateRequest, true),
        ...agentEditTools,
      ]),
    ],
    keys: mcpKeys,
    config,
    stores: {
      accounts: new PostgresRateStore(database, "mcp-accounts"),
      addresses: new PostgresRateStore(database, "mcp-addresses"),
    },
    rateOptions: options.mcpLimits,
    characterEditView: options.characterEditView,
    gameTableView: options.gameTableView,
    shutdown: shutdown.signal,
  });
  app.all(/^\/api\/mcp$/, mcp.route);
  app.get("/api/auth/csrf", issueCsrfToken);
  app.use("/api", csrfProtection);
  const limits = authenticationLimiters({
    loginAddress: new PostgresRateStore(database, "login-address"),
    loginAccount: new PostgresRateStore(database, "login-account"),
    registration: new PostgresRateStore(database, "registration"),
  });
  app.post("/api/auth/login", limits.loginAddress, limits.loginAccount);
  app.post("/api/auth/register", limits.registration);
  const limitMutations = mutationLimiter(
    async (request) => {
      auth.requireWriteOrigin(request);
      return auth.requireActor(request);
    },
    new PostgresRateStore(database, "account-mutations"),
    options.mutationLimits,
  );
  app.use(
    [
      "/api/games",
      "/api/invitations",
      "/api/library",
      "/api/account/mcp-keys",
      "/api/account/agent-settings",
    ],
    limitMutations,
  );
  const routes = Application()
    .prefix("api")
    .registerControllers(
      authController({ auth, config }),
      accountKeysController(auth, mcpKeys),
      approvalPreferencesController({ preferences: approvalPreferences, auth }),
      agentController({
        auth,
        games,
        history: agentHistory,
        runtime: agent,
      }),
      gamesController({ auth, games }),
      classLibraryController(auth, classCatalog),
      gameClassesController(auth, classCatalog, classEdits),
      charactersController({ auth, games, characters }),
      partyController({ auth, characters }),
      throwsController({ auth, games, throws }),
      npcsController({ auth, games, npcs }),
      gameNotesController({ auth, games, notes: gameNotes }),
      membershipsController({ auth, games, memberships }),
      activeSelectionController({ auth, games, memberships }),
      gameInvitationsController({ auth, games, invitations }),
      invitationController({ auth, invitations }),
      gameEventsController({ auth, games, events }, streamOptions),
      rpgSystemsController(),
    );
  mountRoutes(app, routes);
  app.use("/api", (_request, response) => {
    response.status(404).json({ error: { code: "ERR83" } });
  });
  app.use(errorBoundary(invalidCsrfTokenError, options.errorLogger));
  return {
    app,
    dispose: () => {
      shutdown.abort();
      stopProposalExpiry();
      void mcp.close();
      noteIndexing?.dispose();
      events.dispose();
    },
  };
}
