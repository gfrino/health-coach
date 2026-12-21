import { stripModelArtifacts } from '../cleanText';

describe('stripModelArtifacts', () => {
  it('toglie il blocco :::writing di ChatGPT', () => {
    expect(
      stripModelArtifacts(
        ':::writing{variant="standard" id="62184"} You slept 7h 29m, and your recovery markers look better than usual.\n:::',
      ),
    ).toBe('You slept 7h 29m, and your recovery markers look better than usual.\n');
  });

  it('toglie direttive su righe separate e lascia il Markdown', () => {
    expect(
      stripModelArtifacts(':::writing{id="1"}\n**Hai dormito 7 h.**\n\n- bevi acqua\n:::'),
    ).toBe('**Hai dormito 7 h.**\n\n- bevi acqua\n');
  });

  it('toglie i segni di citazione', () => {
    expect(stripModelArtifacts('Ok\uE200cite\uE202turn0\uE201 fatto【4:0†source】.')).toBe(
      'Ok fatto.',
    );
  });

  it('non tocca orari, rapporti e testo normale', () => {
    const s = 'Alle 7:30 hai dormito 7h 29m (rapporto 3:1). Nota: bene!';
    expect(stripModelArtifacts(s)).toBe(s);
  });
});
