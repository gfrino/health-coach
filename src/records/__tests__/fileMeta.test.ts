import { guessMime, sniffMime, titleFromFileName } from '../fileMeta';

describe('fileMeta', () => {
  it("ricava il tipo dal mime o dall'estensione", () => {
    expect(guessMime({ uri: 'file:///x/esami.PDF', mimeType: null, fileName: null })).toBe(
      'application/pdf',
    );
    expect(guessMime({ uri: 'file:///x/a', mimeType: 'image/png', fileName: null })).toBe(
      'image/png',
    );
    expect(
      guessMime({ uri: 'file:///x/a', mimeType: 'application/octet-stream', fileName: 'r.jpg' }),
    ).toBe('image/jpeg');
    expect(guessMime({ uri: 'file:///x/a.docx', mimeType: null, fileName: null })).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(guessMime({ uri: 'file:///x/a', mimeType: 'text/rtf', fileName: null })).toBe(
      'application/rtf',
    );
    expect(guessMime({ uri: 'file:///x/a.zip', mimeType: null, fileName: null })).toBeNull();
  });

  it('usa il nome del file come titolo solo se significativo', () => {
    expect(titleFromFileName('Esami_sangue-2026.pdf')).toBe('Esami sangue 2026');
    expect(titleFromFileName('IMG_1234.jpg')).toBe('');
    expect(titleFromFileName(null)).toBe('');
    expect(titleFromFileName('screenshot_3F2504E0-4F89-11D3-9A0C-0305E82C3301.png')).toBe('');
    expect(titleFromFileName('3F2504E0-4F89-11D3-9A0C-0305E82C3301.PNG')).toBe('');
  });

  it('riconosce il formato dai primi byte', () => {
    const bytes = (...v: (number | string)[]) =>
      new Uint8Array(
        v.flatMap((x) => (typeof x === 'string' ? Array.from(x, (c) => c.charCodeAt(0)) : [x])),
      );
    expect(sniffMime(bytes(0x89, 'PNG\r\n', 0x1a, '\n'))).toBe('image/png');
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffMime(bytes('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffMime(bytes(0, 0, 0, 0x18, 'ftypheic'))).toBe('image/heic');
    expect(sniffMime(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBe('image/webp');
    expect(sniffMime(bytes('GIF89a'))).toBe('image/gif');
    expect(sniffMime(bytes('PK', 3, 4))).toBeNull();
    expect(sniffMime(new Uint8Array())).toBeNull();
  });
});
