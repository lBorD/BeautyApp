// Contas da tela de Financeiro (#84). Os numeros de cada mes vem prontos da API
// (lBorD/api#76); aqui so se organiza a comparacao entre o ano escolhido e o
// anterior, sem depender de tela, para poder testar.

export const MONTH_SHORT_LABELS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const MONTH_LONG_LABELS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

// O que o grafico pode comparar.
export const CHART_METRICS = [
  { key: 'revenue', label: 'Faturamento', isCurrency: true },
  { key: 'appointments', label: 'Atendimentos', isCurrency: false },
  { key: 'clientsServed', label: 'Clientes', isCurrency: false },
];

const EMPTY_MONTH = Object.freeze({
  revenue: 0,
  appointments: 0,
  canceled: 0,
  averageTicket: 0,
  clientsServed: 0,
  newClients: 0,
  deposits: 0,
  // Repasses das auxiliares (api#51): so o que nao e dinheiro da dona.
  payouts: 0,
  ownerRevenue: 0,
  payoutsByProfessional: [],
});

const roundCurrency = (value = 0) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

export const toMonthKey = (year, monthIndex) => `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

// O ano escolhido e o anterior inteiros: 24 meses, dentro do limite da API.
export const getSummaryRange = (year) => ({ from: `${year - 1}-01`, to: `${year}-12` });

// Mes que ja passou, o mes de hoje ou um mes que ainda vai chegar.
export const getMonthPhase = (year, monthIndex, today = new Date()) => {
  const target = year * 12 + monthIndex;
  const current = today.getFullYear() * 12 + today.getMonth();

  if (target < current) {
    return 'past';
  }

  return target === current ? 'current' : 'future';
};

// Mes que abre selecionado: o de hoje no ano atual, dezembro num ano que ja
// passou e janeiro num ano que ainda vai chegar.
export const getDefaultMonthIndex = (year, today = new Date()) => {
  if (year === today.getFullYear()) {
    return today.getMonth();
  }

  return year < today.getFullYear() ? 11 : 0;
};

// Anda `delta` meses a partir de `{ year, monthIndex }`, atravessando o ano:
// um mes antes de janeiro e dezembro do ano anterior.
export const stepMonth = ({ year, monthIndex }, delta) => {
  const index = year * 12 + monthIndex + delta;
  return { year: Math.floor(index / 12), monthIndex: ((index % 12) + 12) % 12 };
};

const normalizeMonth = (month, key) => ({
  ...EMPTY_MONTH,
  ...(month || {}),
  month: key,
});

// Doze linhas, uma por mes, com o ano escolhido e o anterior lado a lado.
export const buildYearComparison = (months = [], year, today = new Date()) => {
  const byKey = new Map((Array.isArray(months) ? months : []).map((month) => [month.month, month]));

  return MONTH_SHORT_LABELS.map((label, monthIndex) => {
    const currentKey = toMonthKey(year, monthIndex);
    const previousKey = toMonthKey(year - 1, monthIndex);

    return {
      monthIndex,
      label,
      longLabel: MONTH_LONG_LABELS[monthIndex],
      phase: getMonthPhase(year, monthIndex, today),
      current: normalizeMonth(byKey.get(currentKey), currentKey),
      previous: normalizeMonth(byKey.get(previousKey), previousKey),
    };
  });
};

// Quanto mudou de um periodo para o outro. Sem base no anterior nao ha
// percentual: "novo" quando agora tem movimento, "none" quando os dois sao zero.
export const calculateVariation = (current, previous) => {
  const currentValue = Number(current || 0);
  const previousValue = Number(previous || 0);

  if (previousValue === 0) {
    return currentValue === 0 ? { kind: 'none' } : { kind: 'new' };
  }

  const percent = Math.round(((currentValue - previousValue) / previousValue) * 100);

  if (percent === 0) {
    return { kind: 'flat', percent: 0 };
  }

  return { kind: percent > 0 ? 'up' : 'down', percent };
};

// Media (ticket) so existe com atendimento: mes sem nenhum nao e "queda de 100%".
export const calculateAverageVariation = (current, currentCount, previous, previousCount) => (
  Number(currentCount || 0) > 0 && Number(previousCount || 0) > 0
    ? calculateVariation(current, previous)
    : { kind: 'none' }
);

export const formatVariation = (variation) => {
  switch (variation?.kind) {
    case 'up':
      return `+${variation.percent}%`;
    case 'down':
      return `−${Math.abs(variation.percent)}%`;
    case 'flat':
      return '0%';
    case 'new':
      return 'novo';
    default:
      return '—';
  }
};

// Ultimo mes que entra no acumulado: o de hoje no ano atual; o ano inteiro
// nos outros.
export const getYearToDateLastMonthIndex = (year, today = new Date()) => (
  year === today.getFullYear() ? today.getMonth() : 11
);

// Soma de janeiro ate `lastMonthIndex`, para um dos lados ('current' ou 'previous').
export const sumPeriod = (entries, side, lastMonthIndex) => {
  const totals = entries
    .filter((entry) => entry.monthIndex <= lastMonthIndex)
    .reduce((acc, entry) => ({
      revenue: acc.revenue + Number(entry[side].revenue || 0),
      appointments: acc.appointments + Number(entry[side].appointments || 0),
      newClients: acc.newClients + Number(entry[side].newClients || 0),
    }), { revenue: 0, appointments: 0, newClients: 0 });

  return {
    ...totals,
    revenue: roundCurrency(totals.revenue),
    averageTicket: totals.appointments > 0 ? roundCurrency(totals.revenue / totals.appointments) : 0,
  };
};

// Maior valor do grafico, para a barra mais alta ocupar a altura toda.
export const getChartMax = (entries, metricKey) => entries.reduce((max, entry) => Math.max(
  max,
  Number(entry.current[metricKey] || 0),
  Number(entry.previous[metricKey] || 0),
), 0);

// Altura da barra em pixels. Valor positivo nunca some: fica com pelo menos
// `minHeight`, para nao parecer mes vazio.
export const getBarHeight = (value, max, fullHeight, minHeight = 3) => {
  const numericValue = Number(value || 0);

  if (numericValue <= 0 || max <= 0) {
    return 0;
  }

  return Math.max(Math.round((numericValue / max) * fullHeight), minHeight);
};

export const hasAnyMovement = (entries, side) => entries.some((entry) => (
  Number(entry[side].appointments || 0) > 0 || Number(entry[side].canceled || 0) > 0
));

// "Faturado ate aqui" (#150): o atendimento ja aconteceu quando terminou ate
// `now`, ou quando foi marcado como concluido antes da hora.
export const isAppointmentDone = (appointment, now = new Date()) => {
  if (appointment?.status === 'completed') {
    return true;
  }

  const endTime = new Date(appointment?.endAt || appointment?.startAt).getTime();
  return Number.isFinite(endTime) && endTime <= now.getTime();
};

// Divide os atendimentos do mes entre o que ja aconteceu e o que ainda esta na
// agenda. Recebe so os validos (sem cancelados); `getValue` e `getDeposit` vem
// da tela, para a conta ser a mesma do resto do Financeiro. A soma das duas
// partes e o faturamento do mes.
//
// "Fora os sinais" (#156) e o valor tirando o sinal que a cliente ja pagou:
// no que ja aconteceu, o que entrou no dia; no que falta, o que ainda vai
// entrar.
export const buildMonthProgress = (
  appointments = [],
  now = new Date(),
  getValue = (appointment) => appointment?.total,
  getDeposit = (appointment) => appointment?.depositAmount,
) => {
  const sums = (Array.isArray(appointments) ? appointments : []).reduce((acc, appointment) => {
    const value = Math.max(Number(getValue(appointment) || 0), 0);
    // Sinal maior que o atendimento nao conta alem do valor dele.
    const deposit = Math.min(Math.max(Number(getDeposit(appointment) || 0), 0), value);

    if (isAppointmentDone(appointment, now)) {
      acc.done += value;
      acc.doneCount += 1;
      acc.doneDeposit += deposit;
      return acc;
    }

    acc.upcoming += value;
    acc.upcomingCount += 1;
    acc.upcomingDeposit += deposit;
    return acc;
  }, {
    done: 0, doneCount: 0, doneDeposit: 0, upcoming: 0, upcomingCount: 0, upcomingDeposit: 0,
  });

  const done = roundCurrency(sums.done);
  const upcoming = roundCurrency(sums.upcoming);
  const expected = roundCurrency(done + upcoming);
  const doneDeposit = roundCurrency(sums.doneDeposit);
  const upcomingDeposit = roundCurrency(sums.upcomingDeposit);
  // Em centavos inteiros: 29/100 em fracao vira 28,999...% e cairia para 28.
  const doneCents = Math.round(done * 100);
  const expectedCents = Math.round(expected * 100);
  const doneNet = roundCurrency(done - doneDeposit);
  const upcomingNet = roundCurrency(upcoming - upcomingDeposit);

  return {
    done,
    doneCount: sums.doneCount,
    doneDeposit,
    doneNet,
    upcoming,
    upcomingCount: sums.upcomingCount,
    upcomingDeposit,
    upcomingNet,
    expected,
    expectedNet: roundCurrency(doneNet + upcomingNet),
    // Arredonda para baixo: so mostra 100% quando o mes inteiro ja aconteceu.
    percent: expectedCents > 0 ? Math.min(Math.floor((doneCents * 100) / expectedCents), 100) : 0,
  };
};
