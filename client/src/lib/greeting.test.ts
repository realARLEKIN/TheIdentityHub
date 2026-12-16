import { test } from "node:test";
import assert from "node:assert/strict";
import { dayPart } from "./greeting";

test("dayPart: bornes des tranches horaires", () => {
  const cases: [number, string][] = [
    [0, "night"], [4, "night"], [5, "morning"], [11, "morning"], [12, "afternoon"],
    [17, "afternoon"], [18, "evening"], [21, "evening"], [22, "night"], [23, "night"],
  ];
  for (const [hour, expected] of cases) assert.equal(dayPart(hour), expected, `${hour}h`);
});
