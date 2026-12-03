Feature: Account-wide GM agent auto-approval

  Scenario: GMA-E2E-01 Enable from Account Settings and play in two games
    Given Avery is the GM of "The Lantern Road" and "Glasswater Isles" with both approval modes off
    When Avery opens approval settings
    Then approval settings show Agent off and MCP off
    When Avery sets Agent auto-approval on in settings and reloads
    Then approval settings show Agent on and MCP off
    When Avery opens the approval chat in "The Lantern Road"
    And asks "Roll 2x10d"
    Then the header shows Auto-approval on and there is one automatic roll in "The Lantern Road"
    When Avery opens the approval chat in "Glasswater Isles"
    And asks "Set Robert's HP to 8"
    Then the header shows Auto-approval on and Robert has 8 HP in "Glasswater Isles"
    When Avery opens approval settings
    And Avery sets Agent auto-approval off in settings and reloads
    And Avery opens the approval chat in "The Lantern Road"
    And asks "Roll 2x10d"
    Then the header shows Manual review and a roll awaits approval in "The Lantern Road"

  Scenario: GMA-E2E-02 Change only the Agent mode from the chat header while switching games
    Given Avery is the GM of "The Lantern Road" and "Glasswater Isles" with both approval modes off
    When Avery opens approval settings
    And Avery sets MCP auto-approval on in settings and reloads
    And Avery opens the approval chat in "The Lantern Road"
    And Avery turns on the Agent header switch
    Then the header shows Auto-approval on and chat is empty
    When Avery opens approval settings
    Then approval settings show Agent on and MCP on
    When Avery opens the approval chat in "Glasswater Isles"
    And asks "Roll something"
    Then the Agent asks for a detail and no roll is committed in "Glasswater Isles"
    When asks "Roll 2x10d"
    Then the header shows Auto-approval on and there is one automatic roll in "Glasswater Isles"
    When Avery turns off the Agent header switch
    And Avery opens approval settings
    Then approval settings show Agent off and MCP on
    When Avery opens the approval chat in "The Lantern Road"
    And asks "Change Agile's notes"
    Then the header shows Manual review and the NPC remains unchanged in "The Lantern Road" until approved

  Scenario: GMA-E2E-03 Reconcile uncertain saves from Settings and the Agent header
    Given Avery is the GM of "The Lantern Road" and "Glasswater Isles" with both approval modes off
    When Avery opens approval settings
    And the browser will lose the next successful Agent approval save response
    And Avery turns on Agent auto-approval in settings
    Then the approval save toast reports an uncertain outcome
    And approval settings show Agent on and MCP off
    When Avery opens the approval chat in "The Lantern Road"
    And the browser will lose the next successful Agent approval save response
    And Avery turns off the Agent header switch
    Then the approval save toast reports an uncertain outcome
    And the header shows Manual review
    When Avery opens approval settings
    Then approval settings show Agent off and MCP off

  Scenario: GMA-E2E-04 Change only the Game Table MCP mode from Account Settings
    Given Avery is the GM of "The Lantern Road" and "Glasswater Isles" with both approval modes off
    When Avery opens approval settings
    And Avery sets MCP auto-approval on in settings and reloads
    Then approval settings show Agent off and MCP on
    When Avery opens the approval chat in "The Lantern Road"
    Then the header shows Manual review
    When Avery opens the approval chat in "Glasswater Isles"
    Then the header shows Manual review
    When Avery opens approval settings
    And Avery sets MCP auto-approval off in settings and reloads
    Then approval settings show Agent off and MCP off
