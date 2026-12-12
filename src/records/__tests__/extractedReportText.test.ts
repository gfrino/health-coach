import type { LabReport, LabResult } from '@/db/repositories/labReportRepository';

import { extractedReportText } from '../attachmentContent';

jest.mock('@/db', () => ({ getDb: jest.fn(), labReportRepository: {} }));
jest.mock('../deviceText', () => ({ readTextOnDevice: jest.fn() }));

const report = (status: LabReport['extractionStatus']): LabReport => ({
  id: 'r1',
  title: '4975',
  reportDate: '2026-12-01',
  mimeType: 'image/jpeg',
  fileName: null,
  sizeBytes: 1000,
  extractionStatus: status,
  summary: 'Colesterolo un po\' alto.',
  createdAt: 0,
});
const result = (over: Partial<LabResult>): LabResult => ({
  id: 'x',
  reportId: 'r1',
  name: 'Colesterolo LDL',
  value: 162,
  valueText: null,
  unit: 'mg/dL',
  refLow: null,
  refHigh: 130,
  refText: null,
  measuredAt: '2026-12-01',
  ...over,
});

describe('extractedReportText', () => {
  it('referto già letto: valori, intervalli, fuori norma, riassunto e come aprire il file', () => {
    const text = extractedReportText(report('extracted'), [
      result({}),
      result({ name: 'Glicemia', value: 88, refLow: 70, refHigh: 99 }),
    ]);
    expect(text).toContain('- Colesterolo LDL: 162 mg/dL (ref. ≤ 130) [HIGH]');
    expect(text).toContain('- Glicemia: 88 mg/dL (ref. 70–99)');
    expect(text).toContain('Summary: Colesterolo');
    expect(text).toContain('read_document with report_id "r1"');
  });

  it('non ancora letto o senza valori: va inviato il file', () => {
    expect(extractedReportText(report('pending'), [result({})])).toBeNull();
    expect(extractedReportText(report('failed'), [result({})])).toBeNull();
    expect(extractedReportText(report('confirmed'), [])).toBeNull();
  });
});
