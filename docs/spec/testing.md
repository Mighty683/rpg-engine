# Testing

- We use vitest for both unit and browser e2e tests
- Place unit tests, module-level integration tests, and frontend component tests next to the source file or module they cover.
- Place cross-module adversarial HTTP API integration tests in `packages/tests/src/api`. Test permission bypasses and persisted effects there; cover user journeys in browser Gherkin scenarios without repeating those journeys as API tests.
- In unit tests we aim for code branch coverage not lines coverage, we test logic not code lines, simple components without logic can skip tests
- We make test cases by input not by output, so we test for given input all we can, do not split test cases when they can be one test we encourage multi assertions
- Browser component tests belong to the frontend package and use regular Vitest tests with mocked API responses to exercise components or features without the application stack.
- Full end-to-end browser tests belong to `packages/tests`; follow its [package guidance](../../packages/tests/AGENTS.md).
- Use `data-testid` selectors in browser tests; do not use `getByRole` etc selectors
- Never use `waitForTimeout` or fixed sleeps to synchronize tests. Wait for an observable condition such as UI state, a response, or a persisted change. Use a controlled clock when testing timers or debouncing.
