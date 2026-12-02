Feature: Account Settings for Game Table MCP

  Scenario: MCP-E2E-01 Generate and keep an account key
    Given Avery is signed in, has no API keys, and is GM of zero games
    When Avery opens Account Settings from the signed-in Account menu
    Then the Game Table MCP section shows the empty state, endpoint, and setup instructions for both clients
    When Avery generates an API key and remembers it as "First key"
    Then the creation dialog shows the full secret and explains that it must be copied before closing
    When Avery copies "First key" and closes the dialog
    Then the clipboard contains its secret and the page shows the identifier and creation date
    When Avery returns through Games and reloads Account Settings
    Then only the persistent metadata for "First key" is visible

  Scenario: MCP-E2E-02 Revoke only the selected account key
    Given Avery has two active keys identified in the scenario as "Codex key" and "Claude Code key"
    When Avery opens Account Settings and chooses Revoke on "Codex key"
    Then the dialog identifies "Codex key" and explains the effect on connected clients
    When Avery cancels
    Then both key rows remain visible
    When Avery opens the same confirmation and confirms revocation
    Then a toast confirms revocation and only the "Claude Code key" row remains
    When Avery reloads Account Settings
    Then "Claude Code key" remains and Avery can still open Games

  Scenario: MCP-E2E-03 Recover a key when the creation response is lost
    Given Avery has no API keys and is on Account Settings
    And the browser will lose the response to Avery's next successful key creation
    When Avery generates an API key
    Then an error toast directs Avery to check the key list before retrying
    When Avery refreshes the list
    Then exactly one key appears, identified in the scenario as "Lost key", with metadata only
    When Avery revokes "Lost key" and generates a replacement
    Then the replacement can be copied from its creation dialog
    And after reloading the replacement is the only active key
