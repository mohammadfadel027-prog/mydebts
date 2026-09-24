import { describe, expect, it } from "vitest";
import { IDLE_LIMIT_MS, idleState } from "./idle";

const MIN = 60_000;

describe("idle logout policy", () => {
  it("signs out only after 12 minutes without interaction", () => {
    expect(IDLE_LIMIT_MS).toBe(12 * MIN);
    expect(idleState(0).action).toBe("none");
    expect(idleState(5 * MIN).action).toBe("none"); // still working
    expect(idleState(10 * MIN).action).toBe("none");
    expect(idleState(12 * MIN).action).toBe("sign-out");
    expect(idleState(30 * MIN).action).toBe("sign-out"); // phone was locked
  });

  it("warns during the last minute with a countdown", () => {
    expect(idleState(11 * MIN).action).toBe("warn");
    expect(idleState(11 * MIN).secondsLeft).toBe(60);
    expect(idleState(11.5 * MIN).secondsLeft).toBe(30);
    expect(idleState(12 * MIN - 500).secondsLeft).toBe(1);
  });
});
