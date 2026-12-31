import { estimateTextEm, getSharedFontSize } from '../sharedFontSize';

const OPTIONS = { baseSize: 17, minSize: 9 };

describe('tamanho de letra compartilhado (#156)', () => {
  it('estima a largura de um valor em reais', () => {
    // R$ 12.345,67 com o espaco sem quebra do toLocaleString.
    const em = estimateTextEm('R$ 12.345,67');
    expect(em).toBeGreaterThan(6.4);
    expect(em).toBeLessThan(7.2);
    expect(estimateTextEm('')).toBe(0);
    expect(estimateTextEm(undefined)).toBe(0);
  });

  it('antes de medir a caixa, usa o tamanho normal', () => {
    expect(getSharedFontSize(['R$ 1.080,00'], 0, OPTIONS)).toBe(17);
    expect(getSharedFontSize([], 120, OPTIONS)).toBe(17);
  });

  it('com espaco de sobra, fica no tamanho normal', () => {
    expect(getSharedFontSize(['R$ 80,00', 'R$ 30,00'], 200, OPTIONS)).toBe(17);
  });

  it('o valor mais largo define o tamanho dos dois', () => {
    const small = ['R$ 80,00'];
    const both = ['R$ 80,00', 'R$ 12.345,67'];
    const sizeBoth = getSharedFontSize(both, 105, OPTIONS);

    expect(getSharedFontSize(small, 105, OPTIONS)).toBe(17);
    expect(sizeBoth).toBeLessThan(17);
    // A ordem nao importa.
    expect(getSharedFontSize([...both].reverse(), 105, OPTIONS)).toBe(sizeBoth);
    // E o valor mais largo cabe na caixa nesse tamanho.
    expect(estimateTextEm(both[1]) * sizeBoth).toBeLessThanOrEqual(105);
  });

  it('desconta o aumento de letra do aparelho', () => {
    const texts = ['R$ 12.345,67'];
    const normal = getSharedFontSize(texts, 120, OPTIONS);
    const bigger = getSharedFontSize(texts, 120, { ...OPTIONS, fontScale: 1.3 });

    expect(bigger).toBeLessThan(normal);
    expect(estimateTextEm(texts[0]) * bigger * 1.3).toBeLessThanOrEqual(120);
  });

  it('nunca passa do piso nem do tamanho normal, e anda de meio em meio ponto', () => {
    expect(getSharedFontSize(['R$ 123.456.789,00'], 20, OPTIONS)).toBe(9);
    const size = getSharedFontSize(['R$ 12.345,67'], 100, OPTIONS);
    expect(size * 2).toBe(Math.round(size * 2));
    expect(size).toBeLessThanOrEqual(17);
  });
});
