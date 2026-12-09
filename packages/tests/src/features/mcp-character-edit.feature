Feature: Character edit review in an MCP App

  Scenario: E2E-01 Review and apply one character edit
    Given a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10
    When the GM asks to set Mira's HP to 12 and base INS to d12 in the MCP host
    Then the review shows HP 18 before 12 and labeled d10 and d12 icons
    And Mira's table card still shows HP 18 and INS d10
    When the GM approves the MCP edit
    Then the review confirms the committed edit for Mira
    And after reloading Mira's table card shows HP 12 and INS d12

  Scenario: E2E-02 Dismiss an HP edit and continue play
    Given a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10
    When the GM asks to set Mira's HP to 12 in the MCP host
    And the GM dismisses the MCP review
    Then the closed review reports dismissal without an apply call
    And after reloading Mira's table card shows HP 18 and INS d10
    When the GM asks to set Mira's HP to 15 in the MCP host
    And the GM approves the MCP edit
    Then the review confirms the committed edit for Mira
    And after reloading Mira's table card shows HP 15 and INS d10

  Scenario: E2E-03 Recover a committed edit after a lost reply
    Given a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10
    When the host prepares Mira's HP 12 edit and delivers duplicate results before input
    Then approval waits for the matching complete input
    When the GM approves and the MCP host withholds the reply after commit
    Then the view shows applying with approval disabled and success withheld
    When the MCP host reports that the first reply was lost
    Then the view offers a retry of the original proposal
    When the GM retries the original MCP proposal
    Then the host sends the original IDs and obtains the same committed receipt
    And the reloaded table shows HP 12 at the revision committed by the first call

  Scenario: E2E-04 Request a fresh review after a stale edit
    Given a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10
    When the GM asks to set Mira's HP to 12 in the MCP host
    And a second GM session changes Mira's HP to 16
    And the GM approves the MCP edit
    Then the review reports a stale edit and asks for a fresh review
    When the GM asks to set Mira's HP to 12 in the MCP host
    Then the review shows HP 16 before 12
    When the GM approves the MCP edit
    Then the review confirms the committed edit for Mira
    And after reloading Mira's table card shows HP 12 and INS d10
