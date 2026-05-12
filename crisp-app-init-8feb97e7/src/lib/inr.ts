export function inr(n: number): string {
  return "₹" + (n ?? 0).toLocaleString("en-IN");
}
