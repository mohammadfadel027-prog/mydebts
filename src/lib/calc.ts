/**
 * Tiny arithmetic evaluator for the Jarde calculator.
 * Hand-written parser (no eval / new Function) supporting + - * / % ( ) and
 * thousands separators, so "1,200,000/89500" works as typed.
 */
export function evaluateExpression(input: string): number | null {
  const src = input.replace(/[,\s]/g, "").replace(/[×x]/g, "*").replace(/÷/g, "/");
  if (!src) return null;
  let i = 0;

  const peek = () => src[i];
  const eat = (ch: string) => (src[i] === ch ? (i++, true) : false);

  // number | ( expr ) | -unary
  function primary(): number | null {
    if (eat("(")) {
      const v = expr();
      if (v === null || !eat(")")) return null;
      return v;
    }
    if (eat("-")) {
      const v = primary();
      return v === null ? null : -v;
    }
    if (eat("+")) return primary();
    const start = i;
    while (i < src.length && /[0-9.]/.test(src[i])) i++;
    if (i === start) return null;
    const n = Number(src.slice(start, i));
    return Number.isFinite(n) ? n : null;
  }

  // * / %
  function term(): number | null {
    let left = primary();
    if (left === null) return null;
    for (;;) {
      const op = peek();
      if (op !== "*" && op !== "/" && op !== "%") return left;
      i++;
      const right = primary();
      if (right === null) return null;
      if ((op === "/" || op === "%") && right === 0) return null; // divide by zero
      left = op === "*" ? left * right : op === "/" ? left / right : left % right;
    }
  }

  // + -
  function expr(): number | null {
    let left = term();
    if (left === null) return null;
    for (;;) {
      const op = peek();
      if (op !== "+" && op !== "-") return left;
      i++;
      const right = term();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
  }

  const value = expr();
  if (value === null || i !== src.length || !Number.isFinite(value)) return null;
  // trim binary-float noise: 0.1+0.2 → 0.3
  return Math.round(value * 1e10) / 1e10;
}
