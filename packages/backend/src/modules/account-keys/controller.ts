import { Controller, RequestError, Route } from "arrow-express";
import type { Actor, AuthService } from "../auth/types.ts";
import { routeId } from "../../shared/http/route-id.ts";
import type { McpKeyService } from "./types.ts";

export function accountKeysController(auth: AuthService, keys: McpKeyService) {
  return Controller()
    .prefix("account/mcp-keys")
    .handler(async (request, response) => {
      response.setHeader("Cache-Control", "no-store");
      if (request.method !== "GET" && request.method !== "HEAD") auth.requireWriteOrigin(request);
      return auth.requireActor(request);
    })
    .registerRoutes(
      Route<Actor>()
        .method("get")
        .path("")
        .handler(async (_request, _response, actor) => ({
          keys: await keys.list(actor.accountId),
        })),
      Route<Actor>()
        .method("post")
        .path("")
        .handler(async (_request, response, actor) => {
          const created = await keys.issue(actor.accountId);
          response.status(201);
          return created;
        }),
      Route<Actor>()
        .method("delete")
        .path(":keyId")
        .handler(async (request, response, actor) => {
          if (!(await keys.revoke(actor.accountId, routeId(request.params.keyId))))
            throw new RequestError(404, { error: { code: "not_found" } });
          response.status(204).end();
        }),
    );
}
