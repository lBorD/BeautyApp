import { canAdjustDuration, canApplyDiscount, canMarkHomeService } from '../optionalFeatures';

const off = { discountEnabled: false, flexibleDurationEnabled: false, homeServiceEnabled: false };
const on = { discountEnabled: true, flexibleDurationEnabled: true, homeServiceEnabled: true };

describe('canAdjustDuration', () => {
  it('oferece o ajuste quando a dona ligou a duracao flexivel', () => {
    expect(canAdjustDuration(on)).toBe(true);
  });

  it('esconde o ajuste quando o recurso esta desligado', () => {
    expect(canAdjustDuration(off)).toBe(false);
    expect(canAdjustDuration(off, { hasCustomDuration: false })).toBe(false);
  });

  it('mantem editavel o atendimento que ja tem duracao ajustada', () => {
    expect(canAdjustDuration(off, { hasCustomDuration: true })).toBe(true);
  });

  it('sem preferencias carregadas, nao oferece', () => {
    expect(canAdjustDuration(undefined)).toBe(false);
  });
});

describe('canApplyDiscount', () => {
  it('oferece o desconto quando a dona ligou o recurso', () => {
    expect(canApplyDiscount(on)).toBe(true);
  });

  it('esconde o desconto quando o recurso esta desligado', () => {
    expect(canApplyDiscount(off)).toBe(false);
    expect(canApplyDiscount(off, { discount: null })).toBe(false);
  });

  it('mantem editavel o atendimento que ja tem desconto', () => {
    expect(canApplyDiscount(off, { discount: { type: 'percent', value: 10, amount: 12 } })).toBe(true);
  });
});

describe('canMarkHomeService', () => {
  it('oferece a marcacao quando a dona ligou o recurso', () => {
    expect(canMarkHomeService(on)).toBe(true);
  });

  it('esconde a marcacao quando o recurso esta desligado', () => {
    expect(canMarkHomeService(off)).toBe(false);
    expect(canMarkHomeService(off, { isHomeService: false })).toBe(false);
    expect(canMarkHomeService(undefined)).toBe(false);
  });

  it('mantem a marcacao no atendimento que ja e a domicilio, para poder desmarcar', () => {
    expect(canMarkHomeService(off, { isHomeService: true })).toBe(true);
  });
});
