// Recurso desligado em Configuracoes esconde a oferta de um ajuste novo. Um
// atendimento que ja tem o ajuste continua mostrando e editavel: isso e dado
// daquele atendimento, nao preferencia da conta.

export const canAdjustDuration = (settings, appointment = null) => Boolean(
  settings?.flexibleDurationEnabled || appointment?.hasCustomDuration,
);

export const canApplyDiscount = (settings, appointment = null) => Boolean(
  settings?.discountEnabled || appointment?.discount,
);

export const canMarkHomeService = (settings, appointment = null) => Boolean(
  settings?.homeServiceEnabled || appointment?.isHomeService,
);
