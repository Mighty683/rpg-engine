Feature: Roll approval in an MCP App

  Scenario: E2E-08 Dismiss a prepared roll and recover a lost approval reply
    Given a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10
    When the GM prepares Mira's public INS roll
    Then the roll review shows Mira, two INS dice and the public audience
    When the GM dismisses the MCP review
    Then the closed review reports dismissal without an apply call
    And the game has no recorded throws
    When the GM prepares Mira's public INS roll
    And the GM approves the roll and loses the reply after commit
    Then the view offers a retry of the original proposal
    When the GM retries the original MCP proposal
    Then the result card shows the only stored throw and both receipts match
