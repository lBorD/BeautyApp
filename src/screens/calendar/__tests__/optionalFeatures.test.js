import { canAdjustDuration, canApplyDiscount } from '../optionalFeatures';

const off = { discountEnabled: false, flexibleDurationEnabled: false };
const on = { discountEnabled: true, flexibleDurationEnabled: true };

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
