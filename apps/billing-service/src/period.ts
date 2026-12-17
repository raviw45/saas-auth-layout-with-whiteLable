// End of a paid term. Calendar arithmetic that clamps instead of overflowing:
// 31 Jan + 1 month is 28/29 Feb (not 3 Mar), and 29 Feb + 1 year is 28 Feb.
export function addInterval(from: Date, interval: string): Date {
  const months = interval === "YEAR" ? 12 : 1;
  const year = from.getUTCFullYear() + Math.floor((from.getUTCMonth() + months) / 12);
  const month = (from.getUTCMonth() + months) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const end = new Date(from);
  end.setUTCDate(1); // avoid overflow while changing month
  end.setUTCFullYear(year, month, Math.min(from.getUTCDate(), lastDay));
  return end;
}
