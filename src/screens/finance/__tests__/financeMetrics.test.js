import {
  buildMonthProgress,
  buildYearComparison,
  calculateAverageVariation,
  calculateVariation,
  formatVariation,
  getBarHeight,
  getChartMax,
  getDefaultMonthIndex,
  getMonthPhase,
  getSummaryRange,
  getYearToDateLastMonthIndex,
  hasAnyMovement,
  isAppointmentDone,
  stepMonth,
  sumPeriod,
  toMonthKey,
} from '../financeMetrics';

// 15 de novembro de 2026, no horario local do aparelho.
const TODAY = new Date(2026, 10, 15, 10, 0, 0);

const month = (key, values = {}) => ({
  month: key,
  revenue: 0,
  appointments: 0,
  canceled: 0,
  averageTicket: 0,
  clientsServed: 0,
  newClients: 0,
  deposits: 0,
  payouts: 0,
  ownerRevenue: 0,
  payoutsByProfessional: [],
  ...values,
});

describe('financeMetrics', () => {
  it('pede o ano escolhido e o anterior inteiros', () => {
    expect(getSummaryRange(2026)).toEqual({ from: '2025-01', to: '2026-12' });
    expect(toMonthKey(2026, 0)).toBe('2026-01');
    expect(toMonthKey(2026, 11)).toBe('2026-12');
  });

  it('sabe se o mes ja passou, e o atual ou ainda vai chegar', () => {
    expect(getMonthPhase(2026, 9, TODAY)).toBe('past');
    expect(getMonthPhase(2026, 10, TODAY)).toBe('current');
    expect(getMonthPhase(2026, 11, TODAY)).toBe('future');
    expect(getMonthPhase(2025, 11, TODAY)).toBe('past');
    expect(getMonthPhase(2027, 0, TODAY)).toBe('future');
  });

  it('abre no mes de hoje, em dezembro de um ano passado e em janeiro de um ano futuro', () => {
    expect(getDefaultMonthIndex(2026, TODAY)).toBe(10);
    expect(getDefaultMonthIndex(2025, TODAY)).toBe(11);
    expect(getDefaultMonthIndex(2027, TODAY)).toBe(0);
  });

  it('anda de mes em mes atravessando o ano', () => {
    expect(stepMonth({ year: 2026, monthIndex: 5 }, 1)).toEqual({ year: 2026, monthIndex: 6 });
    expect(stepMonth({ year: 2026, monthIndex: 0 }, -1)).toEqual({ year: 2025, monthIndex: 11 });
    expect(stepMonth({ year: 2026, monthIndex: 11 }, 1)).toEqual({ year: 2027, monthIndex: 0 });
    expect(stepMonth({ year: 2026, monthIndex: 3 }, -15)).toEqual({ year: 2025, monthIndex: 0 });
  });

  it('monta os 12 meses com o ano anterior ao lado e preenche os meses vazios', () => {
    const entries = buildYearComparison([
      month('2026-03', { revenue: 500, appointments: 5 }),
      month('2025-03', { revenue: 400, appointments: 4 }),
      month('2024-03', { revenue: 999 }),
    ], 2026, TODAY);

    expect(entries).toHaveLength(12);
    expect(entries[2]).toEqual(expect.objectContaining({
      monthIndex: 2,
      label: 'mar',
      longLabel: 'março',
      phase: 'past',
    }));
    expect(entries[2].current.revenue).toBe(500);
    expect(entries[2].previous.revenue).toBe(400);
    expect(entries[0].current).toEqual(month('2026-01'));
    expect(entries[0].previous).toEqual(month('2025-01'));
  });

  it('resposta sem meses vira um ano zerado', () => {
    const entries = buildYearComparison(undefined, 2026, TODAY);
    expect(entries.every((entry) => entry.current.revenue === 0)).toBe(true);
    expect(hasAnyMovement(entries, 'current')).toBe(false);
  });

  it.each([
    [120, 100, { kind: 'up', percent: 20 }, '+20%'],
    [80, 100, { kind: 'down', percent: -20 }, '−20%'],
    [100, 100, { kind: 'flat', percent: 0 }, '0%'],
    [100.4, 100, { kind: 'flat', percent: 0 }, '0%'],
    [50, 0, { kind: 'new' }, 'novo'],
    [0, 0, { kind: 'none' }, '—'],
    [0, 300, { kind: 'down', percent: -100 }, '−100%'],
  ])('variacao de %p sobre %p', (current, previous, expected, label) => {
    const variation = calculateVariation(current, previous);
    expect(variation).toEqual(expected);
    expect(formatVariation(variation)).toBe(label);
  });

  it('ticket medio sem atendimento num dos lados nao vira queda de 100%', () => {
    expect(calculateAverageVariation(0, 0, 180, 4)).toEqual({ kind: 'none' });
    expect(calculateAverageVariation(180, 4, 0, 0)).toEqual({ kind: 'none' });
    expect(calculateAverageVariation(90, 2, 100, 3)).toEqual({ kind: 'down', percent: -10 });
  });

  it('acumulado vai ate o mes de hoje no ano atual e o ano inteiro nos outros', () => {
    expect(getYearToDateLastMonthIndex(2026, TODAY)).toBe(10);
    expect(getYearToDateLastMonthIndex(2025, TODAY)).toBe(11);
    expect(getYearToDateLastMonthIndex(2027, TODAY)).toBe(11);
  });

  it('soma o periodo, arredonda e calcula o ticket medio', () => {
    const entries = buildYearComparison([
      month('2026-01', { revenue: 100.1, appointments: 2, newClients: 1 }),
      month('2026-02', { revenue: 100.2, appointments: 1, newClients: 2 }),
      month('2026-12', { revenue: 999, appointments: 9, newClients: 9 }),
      month('2025-01', { revenue: 50, appointments: 1 }),
    ], 2026, TODAY);

    expect(sumPeriod(entries, 'current', 10)).toEqual({
      revenue: 200.3,
      appointments: 3,
      newClients: 3,
      averageTicket: 66.77,
    });
    expect(sumPeriod(entries, 'previous', 10)).toEqual({
      revenue: 50,
      appointments: 1,
      newClients: 0,
      averageTicket: 50,
    });
    expect(sumPeriod(buildYearComparison([], 2026, TODAY), 'current', 11).averageTicket).toBe(0);
  });

  it('escala as barras pelo maior valor dos dois anos', () => {
    const entries = buildYearComparison([
      month('2026-05', { revenue: 300 }),
      month('2025-07', { revenue: 600 }),
    ], 2026, TODAY);

    expect(getChartMax(entries, 'revenue')).toBe(600);
    expect(getBarHeight(600, 600, 120)).toBe(120);
    expect(getBarHeight(300, 600, 120)).toBe(60);
    // Valor pequeno nao some.
    expect(getBarHeight(1, 600, 120)).toBe(3);
    expect(getBarHeight(0, 600, 120)).toBe(0);
    expect(getBarHeight(10, 0, 120)).toBe(0);
  });

  it('percebe quando o ano anterior nao tem movimento', () => {
    const entries = buildYearComparison([month('2026-05', { appointments: 3 })], 2026, TODAY);
    expect(hasAnyMovement(entries, 'current')).toBe(true);
    expect(hasAnyMovement(entries, 'previous')).toBe(false);

    const onlyCanceled = buildYearComparison([month('2025-05', { canceled: 1 })], 2026, TODAY);
    expect(hasAnyMovement(onlyCanceled, 'previous')).toBe(true);
  });

  describe('faturado ate aqui (#150)', () => {
    // TODAY e 15/11/2026 as 10h.
    const at = (day, hour, minute = 0) => new Date(2026, 10, day, hour, minute).toISOString();
    const appointment = (startDay, startHour, endHour, values = {}) => ({
      startAt: at(startDay, startHour),
      endAt: at(startDay, endHour),
      status: 'scheduled',
      total: 100,
      depositAmount: 0,
      ...values,
    });

    it('conta como feito o atendimento que ja terminou, mesmo sem marcar concluido', () => {
      expect(isAppointmentDone(appointment(14, 14, 15), TODAY)).toBe(true);
      // Terminou exatamente agora.
      expect(isAppointmentDone(appointment(15, 9, 10), TODAY)).toBe(true);
      // Comecou e ainda nao terminou.
      expect(isAppointmentDone(appointment(15, 9, 11), TODAY)).toBe(false);
      expect(isAppointmentDone(appointment(20, 9, 10), TODAY)).toBe(false);
    });

    it('conta como feito o concluido antes da hora', () => {
      expect(isAppointmentDone(appointment(15, 14, 15, { status: 'completed' }), TODAY)).toBe(true);
    });

    it('sem endAt, usa o inicio', () => {
      expect(isAppointmentDone({ startAt: at(15, 9), status: 'scheduled' }, TODAY)).toBe(true);
      expect(isAppointmentDone({ startAt: at(15, 11), status: 'scheduled' }, TODAY)).toBe(false);
      expect(isAppointmentDone({ status: 'scheduled' }, TODAY)).toBe(false);
    });

    it('divide o mes entre feito e o que falta, e a soma e o previsto', () => {
      const progress = buildMonthProgress([
        appointment(3, 9, 10, { total: 150.5 }),
        appointment(14, 14, 15, { total: 80, status: 'completed' }),
        appointment(15, 9, 11, { total: 120, depositAmount: 30 }),
        appointment(28, 9, 10, { total: 49.5, depositAmount: 20 }),
      ], TODAY);

      expect(progress).toEqual({
        done: 230.5,
        doneCount: 2,
        doneDeposit: 0,
        doneNet: 230.5,
        upcoming: 169.5,
        upcomingCount: 2,
        upcomingDeposit: 50,
        upcomingNet: 119.5,
        expected: 400,
        expectedNet: 350,
        percent: 57,
      });
    });

    it('tira os sinais do que ja foi feito, do que falta e do previsto (#156)', () => {
      const progress = buildMonthProgress([
        appointment(3, 9, 10, { total: 100, depositAmount: 30 }),
        appointment(14, 14, 15, { total: 80, depositAmount: 80, status: 'completed' }),
        appointment(20, 9, 10, { total: 60.1, depositAmount: 20.05 }),
        appointment(28, 9, 10, { total: 45 }),
      ], TODAY);

      expect(progress.done).toBe(180);
      expect(progress.doneDeposit).toBe(110);
      expect(progress.doneNet).toBe(70);
      expect(progress.upcoming).toBe(105.1);
      expect(progress.upcomingDeposit).toBe(20.05);
      expect(progress.upcomingNet).toBe(85.05);
      expect(progress.expected).toBe(285.1);
      expect(progress.expectedNet).toBe(155.05);
      // O percentual continua sobre o total, nao sobre o fora os sinais.
      expect(progress.percent).toBe(63);
    });

    it('fora os sinais nunca fica negativo, nem no que ja foi feito', () => {
      const progress = buildMonthProgress([
        appointment(3, 9, 10, { total: 50, depositAmount: 80 }),
        appointment(20, 9, 10, { total: 40, depositAmount: 100 }),
      ], TODAY);

      expect(progress.doneDeposit).toBe(50);
      expect(progress.doneNet).toBe(0);
      expect(progress.upcomingNet).toBe(0);
      expect(progress.expectedNet).toBe(0);
    });

    it('usa a conta de valor e sinal que a tela passar', () => {
      const progress = buildMonthProgress(
        [appointment(3, 9, 10, { price: 90, total: undefined })],
        TODAY,
        (item) => item.total ?? item.price,
        () => 0,
      );

      expect(progress.done).toBe(90);
      expect(progress.percent).toBe(100);
    });

    it('nao erra o percentual por fracao de centavo', () => {
      const progress = buildMonthProgress([
        appointment(3, 9, 10, { total: 29 }),
        appointment(20, 9, 10, { total: 71 }),
      ], TODAY);

      expect(progress.percent).toBe(29);
    });

    it('so mostra 100% quando o mes inteiro ja aconteceu', () => {
      const almost = buildMonthProgress([
        appointment(3, 9, 10, { total: 999 }),
        appointment(20, 9, 10, { total: 1 }),
      ], TODAY);

      expect(almost.percent).toBe(99);
    });

    it('sinal maior que o atendimento nao passa do valor dele', () => {
      const progress = buildMonthProgress([appointment(20, 9, 10, { total: 50, depositAmount: 80 })], TODAY);
      expect(progress.upcomingDeposit).toBe(50);
    });

    it('mes sem atendimento fica zerado, sem dividir por zero', () => {
      expect(buildMonthProgress([], TODAY)).toEqual({
        done: 0,
        doneCount: 0,
        doneDeposit: 0,
        doneNet: 0,
        upcoming: 0,
        upcomingCount: 0,
        upcomingDeposit: 0,
        upcomingNet: 0,
        expected: 0,
        expectedNet: 0,
        percent: 0,
      });
      expect(buildMonthProgress(undefined, TODAY).expected).toBe(0);
    });
  });
});
