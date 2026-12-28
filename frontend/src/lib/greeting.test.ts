import { expect, it } from "vitest";

import { getGreeting } from "./greeting";

it.each([
  [4, "Good evening"],
  [5, "Good morning"],
  [11, "Good morning"],
  [12, "Good afternoon"],
  [17, "Good afternoon"],
  [18, "Good evening"],
])("greets at %i:00 with %s", (hour, greeting) => {
  expect(getGreeting(hour)).toBe(greeting);
});
