import { describe, expect, it } from "vitest";
import { evaluateExpression } from "./calc";

describe("calculator", () => {
  it("respects operator precedence and parentheses", () => {
    expect(evaluateExpression("2+3*4")).toBe(14);
    expect(evaluateExpression("(2+3)*4")).toBe(20);
    expect(evaluateExpression("-5+2")).toBe(-3);
  });
  it("handles Lebanese-style typing", () => {
    expect(evaluateExpression("1,200,000/89500")).toBe(13.4078212291);
    expect(evaluateExpression("100 × 0.935")).toBe(93.5);
    expect(evaluateExpression("89500÷2")).toBe(44750);
  });
  it("cleans float noise", () => {
    expect(evaluateExpression("0.1+0.2")).toBe(0.3);
  });
  it("returns null on bad input", () => {
    expect(evaluateExpression("")).toBeNull();
    expect(evaluateExpression("5+")).toBeNull();
    expect(evaluateExpression("5/0")).toBeNull();
    expect(evaluateExpression("abc")).toBeNull();
    expect(evaluateExpression("(2+3")).toBeNull();
  });
});
