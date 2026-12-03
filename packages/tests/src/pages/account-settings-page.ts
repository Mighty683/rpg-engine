import type { Page } from "playwright";

const keysPath = "/api/account/mcp-keys";

export class AccountSettingsPage {
  constructor(private readonly page: Page) {}

  get empty() {
    return this.page.getByTestId("no-mcp-keys");
  }
  get rows() {
    return this.page.getByTestId(/^mcp-key-[a-f0-9]{8}$/);
  }
  get secret() {
    return this.page.getByTestId("mcp-secret");
  }
  get secretInstructions() {
    return this.page.getByTestId("mcp-secret-instructions");
  }
  get endpoint() {
    return this.page.getByTestId("mcp-endpoint");
  }
  get codex() {
    return this.page.getByTestId("mcp-codex-setup");
  }
  get claude() {
    return this.page.getByTestId("mcp-claude-setup");
  }
  get creationError() {
    return this.page.getByTestId("mcp-create-error-toast");
  }
  get revocationToast() {
    return this.page.getByTestId("mcp-revoked-toast");
  }
  approval(surface: "agent" | "mcp") {
    return this.page.getByTestId(`settings-${surface}-auto-approval`);
  }

  get approvalSaveUnconfirmed() {
    return this.page.getByText("Could not confirm the approval mode save.", { exact: true });
  }

  loseNextApprovalResponse() {
    return this.loseNextMutationResponse("/api/account/agent-settings/agent", "PUT", 200);
  }

  row(id: string) {
    return this.page.getByTestId(`mcp-key-${id.slice(0, 8)}`);
  }

  async open() {
    await this.page.getByTestId("open-account-menu").click();
    await this.page.getByTestId("open-account-settings").click();
    await this.page.getByTestId("account-settings").waitFor();
  }

  async generate() {
    await this.page.getByTestId("generate-mcp-key").click();
  }

  async generateAndReadId() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        (response) => response.url().endsWith(keysPath) && response.request().method() === "POST",
      ),
      this.generate(),
    ]);
    if (response.status() !== 201) throw new Error(`Key creation failed (${response.status()}).`);
    const { key } = (await response.json()) as { key: { id: string } };
    return key.id;
  }

  loseNextCreationResponse() {
    return this.loseNextMutationResponse(keysPath, "POST", 201);
  }

  private loseNextMutationResponse(path: string, method: "PUT" | "POST", expectedStatus: number) {
    let responsePending = true;
    return this.page.route(`**${path}`, async (route) => {
      if (!responsePending || route.request().method() !== method) {
        await route.continue();
        return;
      }
      responsePending = false;
      const response = await route.fetch();
      if (response.status() !== expectedStatus)
        throw new Error(`${method} ${path} returned ${response.status()}.`);
      await route.abort();
    });
  }

  async refresh() {
    await this.page.getByTestId("refresh-mcp-keys").click();
  }

  async copy() {
    await this.page.getByTestId("copy-mcp-key").click();
  }

  async closeSecret() {
    await this.page.getByTestId("close-mcp-secret").click();
    await this.secret.waitFor({ state: "hidden" });
  }

  async revoke(id: string) {
    await this.row(id).getByTestId("revoke-mcp-key").click();
  }

  async cancelRevocation() {
    await this.page.getByTestId("cancel-revoke-mcp-key").click();
  }

  async confirmRevocation() {
    await this.page.getByTestId("confirm-revoke-mcp-key").click();
  }

  async confirmationText() {
    const confirm = this.page.getByTestId("confirm-revoke-mcp-key");
    await confirm.waitFor();
    return confirm.evaluate((button) => {
      const dialog = button.closest('[role="dialog"]');
      return ["aria-labelledby", "aria-describedby"]
        .map(
          (attribute) =>
            document.getElementById(dialog?.getAttribute(attribute) ?? "")?.textContent,
        )
        .join(" ");
    });
  }
}
