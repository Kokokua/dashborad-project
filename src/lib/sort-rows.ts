/** Sort table rows by one column; rows without a value stay last in both directions (instructor heatmap, P-27). */
export function sortRows<T>(rows: T[], value: (row: T) => string | number | null | undefined, dir: 1 | -1): T[] {
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return (typeof x === "string" && typeof y === "string" ? x.localeCompare(y) : Number(x) - Number(y)) * dir;
  });
}
