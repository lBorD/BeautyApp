// Duracao ajustada so naquele atendimento: ela sabe de cabeca quais clientes
// demoram mais ou menos, e o cadastro do servico continua sendo o padrao.
// `null` e o padrao, a soma do estimatedTime dos servicos - o mesmo contrato do
// `durationMinutes` da API.

export const MIN_DURATION_MINUTES = 5;
// Mesmo teto que a API aceita.
export const MAX_DURATION_MINUTES = 12 * 60;
// Cada marca da barrinha vale 5 min. Digitando, qualquer minuto inteiro vale.
export const DURATION_STEP_MINUTES = 5;

export const getEffectiveDuration = (defaultMinutes, customMinutes) => (
  customMinutes ?? defaultMinutes
);

export const clampDuration = (minutes) => Math.min(
  MAX_DURATION_MINUTES,
  Math.max(MIN_DURATION_MINUTES, Math.round(Number(minutes) || 0)),
);

// Chegar exatamente no padrao deixa de ser ajuste, entao o "ajustado" some
// sozinho em vez de mostrar um ajuste igual ao padrao.
export const normalizeCustomDuration = ({ defaultMinutes, minutes }) => {
  const next = clampDuration(minutes);
  return next === defaultMinutes ? null : next;
};

// Agendamento salvo antes da API conhecer a duracao ajustada nao traz
// `hasCustomDuration` e e tratado como padrao.
export const getInitialCustomDuration = (appointment) => (
  appointment?.hasCustomDuration ? Number(appointment.durationMinutes) : null
);

export const calculateEndAt = (startAt, minutes) => (
  new Date(startAt.getTime() + minutes * 60 * 1000)
);

// Campo de digitar: so digitos. Devolve `{ minutes }` ou `{ error }`.
export const parseTypedDuration = (text) => {
  const digits = String(text ?? '').replace(/\D/g, '');

  if (!digits) {
    return { error: 'Digite os minutos.' };
  }

  const minutes = Number(digits);

  if (minutes < MIN_DURATION_MINUTES) {
    return { error: `O mínimo é ${MIN_DURATION_MINUTES} min.` };
  }

  if (minutes > MAX_DURATION_MINUTES) {
    return { error: 'O máximo é 12 h.' };
  }

  return { minutes };
};

// Rotulo curto das marcas da barrinha: "30", "1h", "1h30".
export const formatRulerLabel = (minutes) => {
  if (minutes < 60) {
    return String(minutes);
  }

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours}h`;
};

// A barrinha e uma regua que rola na horizontal: a marca embaixo do ponteiro
// central e o valor escolhido. A primeira marca (5 min) fica no deslocamento 0.
export const durationToRulerOffset = (minutes, tickSpacing) => (
  ((clampDuration(minutes) - MIN_DURATION_MINUTES) / DURATION_STEP_MINUTES) * tickSpacing
);

export const rulerOffsetToDuration = (offset, tickSpacing) => clampDuration(
  MIN_DURATION_MINUTES + Math.round(offset / tickSpacing) * DURATION_STEP_MINUTES,
);

export const getRulerTicks = () => Array.from(
  { length: (MAX_DURATION_MINUTES - MIN_DURATION_MINUTES) / DURATION_STEP_MINUTES + 1 },
  (_, index) => MIN_DURATION_MINUTES + index * DURATION_STEP_MINUTES,
);
