Feature: Read game table results in MCP Apps

  Scenario: E2E-05 Browse one character, the party and their empty states
    Given a Game Table MCP host with active and inactive characters
    When the GM opens the character card in the MCP host
    Then the active character card is read-only
    When the GM opens the party cards in the MCP host
    Then the party contains the active characters in order and stacks on narrow screens
    When the GM requests an inactive character and opens an empty party
    Then both views show their corresponding empty states

  Scenario: E2E-06 Browse roll history and its empty state
    Given a Game Table MCP host with active and inactive characters
    When the GM opens empty roll history and records an opposed roll
    Then the history shows the saved dice and opposed result as read-only

  Scenario: E2E-07 Browse notebook matches and incomplete coverage
    Given a Game Table MCP host with active and inactive characters
    When the GM searches the MCP notebook for a saved detail
    Then note matches disclose their excerpts and report incomplete coverage
    When the GM searches the MCP notebook for an unmatched detail
    Then the view shows the empty result and incomplete coverage
