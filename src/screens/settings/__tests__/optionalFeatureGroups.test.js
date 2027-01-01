import { FEATURE_GROUPS, getGroupSummary } from '../optionalFeatureGroups';

const agenda = FEATURE_GROUPS.find((group) => group.key === 'agenda');
const finance = FEATURE_GROUPS.find((group) => group.key === 'finance');

describe('resumo do grupo fechado', () => {
  it('nada ligado', () => {
    expect(getGroupSummary(agenda, {})).toBe('Nenhum ligado');
    expect(getGroupSummary(finance, { monthProgressEnabled: false })).toBe('Nenhum ligado');
  });

  it('conta os ligados do grupo', () => {
    expect(getGroupSummary(agenda, { discountEnabled: true })).toBe('1 de 4 ligado');
    expect(getGroupSummary(agenda, {
      discountEnabled: true,
      whatsappConfirmationEnabled: true,
      monthProgressEnabled: true,
    })).toBe('2 de 4 ligados');
  });

  it('conta as opções financeiras, inclusive as aninhadas', () => {
    expect(finance.features).toHaveLength(10);
    expect(getGroupSummary(finance, { monthProgressEnabled: true })).toBe('1 de 10 ligado');
    expect(getGroupSummary(finance, { financeDisplay: { hideValues: true } })).toBe('1 de 10 ligado');
  });

  it('a regua e o texto da mensagem nao contam como recurso', () => {
    expect(getGroupSummary(agenda, {
      durationRulerEnabled: true,
      whatsappConfirmationTemplate: 'Oi',
    })).toBe('Nenhum ligado');
  });
});
