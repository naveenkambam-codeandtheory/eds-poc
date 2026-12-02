import { describe, expect, it } from 'vitest';
import { csvCell, issuesToCsv } from '../core/csv';

describe('csv export', () => {
  it('escapes quotes, commas, newlines', () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  });
  it('neutralises formula injection', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-1+1')).toBe("'-1+1");
  });
  it('writes header + rows', () => {
    const out = issuesToCsv([{ id: '1', category: 'link', severity: 'critical', confidence: 'confirmed', sourceUrl: 'https://a/', targetUrl: 'https://a/x', status: 404, reason: 'Not found', suggestedAction: 'Fix', checkedAt: 't', detail: { internal: true } }]);
    expect(out.split('\r\n')).toHaveLength(2);
    expect(out).toContain('internal=true');
  });
});
