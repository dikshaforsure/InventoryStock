// Shapes of /api/counts/:countId/report, as the final report screen reads them.
export type ReportLine = { itemId: string; item: string; shelf: string; expected: number; packSize: number; official: number | null;
  variance: number | null; reason: string | null; recordedBy: string | null };
export type Audit = { kind: string; actor: string; from: string; to: string; revision: number; reason: string | null; at: string };
export type FinalReport = { countId: string; name: string; status: string; revision: number; lines: ReportLine[]; audit: Audit[] };

// CSV of the approved lines and the audit trail. Text that a spreadsheet would read as a formula is quoted inert.
export function reportCsv(report: FinalReport, statusName: Record<string, string>): string {
  const cell = (value: string | number | null) => {
    if (value === null) return '';
    if (typeof value === 'number') return String(value);
    const text = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  const rows: (string | number | null)[][] = [
    ['Final report', report.name], ['Count revision', report.revision], [],
    ['Item', 'Shelf', 'Expected', 'Official', 'Variance', 'Reason', 'Recorded by'],
    ...report.lines.map(l => [l.item, l.shelf, l.expected, l.official, l.variance, l.reason, l.recordedBy]), [],
    ['Action', 'By', 'From', 'To', 'Revision', 'Reason', 'At (UTC)'],
    ...report.audit.map(a => [a.kind, a.actor, statusName[a.from] ?? a.from, statusName[a.to] ?? a.to, a.revision, a.reason, a.at]),
  ];
  return rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
