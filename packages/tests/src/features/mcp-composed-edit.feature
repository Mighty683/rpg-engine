Feature: Party cards and character edit in one MCP result

  Scenario: E2E-09 Dismiss and approve an edit in either block order
    Given a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10
    When the GM opens the combined party and HP edit with party first
    Then the combined view shows party first and Mira has HP 18
    When the GM dismisses the MCP review
    Then the closed review reports dismissal without an apply call
    And the combined view shows party first and Mira has HP 18
    When the GM opens the combined party and HP edit with edit first
    And the GM approves the combined edit and the card refresh fails
    Then the combined view shows edit first and Mira has HP 18
    When the GM retries the card refresh
    Then the combined view shows edit first and Mira has HP 12
    And the combined view retains one edit receipt and sends only scoped refresh calls
    And after reloading Mira's table card shows HP 12 and INS d12
