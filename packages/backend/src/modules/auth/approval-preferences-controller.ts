import { Controller, RequestError, Route } from "arrow-express";
import { badRequest } from "../../shared/http/errors.ts";
import { compileSchema } from "../../shared/validation/parse.ts";
import { approvalSettingSchema, approvalSurfaceSchema } from "./schema.ts";
import type { Actor, ApprovalPreferences, AuthService } from "./types.ts";

const validSurface = compileSchema(approvalSurfaceSchema);
const validSetting = compileSchema(approvalSettingSchema);

export function approvalPreferencesController(services: {
  auth: AuthService;
  preferences: ApprovalPreferences;
}) {
  const { auth, preferences } = services;
  return Controller()
    .prefix("account/agent-settings")
    .handler(async (request, response) => {
      response.setHeader("Cache-Control", "no-store");
      if (request.method !== "GET" && request.method !== "HEAD") auth.requireWriteOrigin(request);
      return auth.requireActor(request);
    })
    .registerRoutes(
      Route<Actor>()
        .method("get")
        .path("")
        .handler(async (_request, _response, { accountId }) => {
          const settings = await preferences.readAll(accountId);
          if (!settings) throw new RequestError(401, { error: { code: "unauthorized" } });
          return settings;
        }),
      Route<Actor>()
        .method("put")
        .path(":surface")
        .handler(async (request, _response, { accountId }) => {
          const { surface } = request.params;
          const body: unknown = request.body;
          if (!validSurface(surface) || !validSetting(body)) badRequest();
          const saved = await preferences.set(accountId, surface, body.approvalMode);
          if (!saved) throw new RequestError(401, { error: { code: "unauthorized" } });
          return { approvalMode: saved.mode };
        }),
    );
}
