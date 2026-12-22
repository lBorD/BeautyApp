import {
  CONFIRMATION_FIELDS,
  DEFAULT_CONFIRMATION_TEMPLATE,
  buildConfirmationWhatsAppUrl,
  fillConfirmationMessage,
  formatConfirmationDay,
  formatConfirmationTime,
  formatServiceList,
  getConfirmationEntrySectionKey,
  getConfirmationServiceNames,
  getConfirmationStatus,
  getUndoConfirmationState,
  hasWhatsAppPhone,
  isConfirmedAppointment,
  resolveConfirmationTemplate,
  selectConfirmableAppointments,
  summarizeConfirmations,
  toStoredConfirmationTemplate,
} from '../whatsappConfirmation';

// Sexta, 18/12/2026, 18h: a vespera do sabado.
const NOW = new Date(2026, 11, 18, 18, 0);
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

const appointment = (overrides = {}) => ({
  id: 1,
  status: 'scheduled',
  clientName: 'Ana',
  clientPhone: '+55 (11) 98765-4321',
  startAt: at(19, 14),
  services: [{ serviceId: 2, serviceName: 'Design de sobrancelha' }],
  serviceName: 'Design de sobrancelha',
  confirmationStatus: 'not_sent',
  confirmationSentAt: null,
  confirmedAt: null,
  ...overrides,
});

describe('mensagem de confirmacao', () => {
  it('preenche a mensagem padrao', () => {
    expect(fillConfirmationMessage(DEFAULT_CONFIRMATION_TEMPLATE, appointment(), NOW)).toBe(
      'Oi, Ana! Tudo bem? Passando para confirmar seu horário de Design de sobrancelha amanhã (19/12), às 14:00. Posso confirmar? 😊',
    );
  });

  it('a mensagem padrao usa todos os campos do editor', () => {
    CONFIRMATION_FIELDS.forEach(({ token }) => {
      expect(DEFAULT_CONFIRMATION_TEMPLATE).toContain(token);
    });
  });

  it('junta varios procedimentos com virgula e "e"', () => {
    const item = appointment({
      services: [
        { serviceName: 'Design' },
        { serviceName: 'Henna' },
        { name: 'Buço' },
      ],
    });

    expect(fillConfirmationMessage('[Procedimentos]', item, NOW)).toBe('Design, Henna e Buço');
  });

  it('cai no nome juntado pela API quando nao ha lista de servicos', () => {
    const item = appointment({ services: [], serviceName: 'Design + Henna' });

    expect(getConfirmationServiceNames(item)).toEqual(['Design', 'Henna']);
    expect(fillConfirmationMessage('[Procedimentos]', item, NOW)).toBe('Design e Henna');
  });

  it('aceita o campo digitado com outra caixa ou sem acento', () => {
    expect(fillConfirmationMessage('[nome] [DIA] [Horario] [horário] [procedimento]', appointment(), NOW))
      .toBe('Ana amanhã (19/12) 14:00 14:00 Design de sobrancelha');
  });

  it('deixa como esta o que nao e campo', () => {
    expect(fillConfirmationMessage('Traga [foto] de referência', appointment(), NOW))
      .toBe('Traga [foto] de referência');
  });

  it('mensagem com quebra de linha e repeticao de campo', () => {
    expect(fillConfirmationMessage('Oi, [Nome]!\nAté [Dia], [Nome].', appointment(), NOW))
      .toBe('Oi, Ana!\nAté amanhã (19/12), Ana.');
  });
});

describe('dia e horario', () => {
  it.each([
    [at(18, 20), 'hoje (18/12)'],
    [at(19, 9), 'amanhã (19/12)'],
    [at(20, 9), 'no domingo (20/12)'],
    [at(21, 9), 'na segunda-feira (21/12)'],
    [at(26, 9), 'no sábado (26/12)'],
  ])('%s vira "%s"', (startAt, expected) => {
    expect(formatConfirmationDay(startAt, NOW)).toBe(expected);
  });

  it('conta amanha pelo calendario, mesmo enviando tarde da noite', () => {
    expect(formatConfirmationDay(at(19, 8), new Date(2026, 11, 18, 23, 59))).toBe('amanhã (19/12)');
  });

  it('vira o ano', () => {
    expect(formatConfirmationDay(new Date(2027, 0, 1, 9), new Date(2026, 11, 31, 18))).toBe('amanhã (01/01)');
  });

  it('horario com dois digitos', () => {
    expect(formatConfirmationTime(at(19, 9, 5))).toBe('09:05');
  });

  it.each([
    [[], ''],
    [['Design'], 'Design'],
    [['Design', ' ', 'Henna'], 'Design e Henna'],
  ])('lista %j', (names, expected) => {
    expect(formatServiceList(names)).toBe(expected);
  });
});

describe('texto salvo', () => {
  it('sem texto salvo usa o padrao', () => {
    expect(resolveConfirmationTemplate({ whatsappConfirmationTemplate: '' })).toBe(DEFAULT_CONFIRMATION_TEMPLATE);
    expect(resolveConfirmationTemplate({ whatsappConfirmationTemplate: '   ' })).toBe(DEFAULT_CONFIRMATION_TEMPLATE);
    expect(resolveConfirmationTemplate({})).toBe(DEFAULT_CONFIRMATION_TEMPLATE);
  });

  it('usa o texto da dona', () => {
    expect(resolveConfirmationTemplate({ whatsappConfirmationTemplate: 'Oi, [Nome]' })).toBe('Oi, [Nome]');
  });

  it('o padrao e gravado vazio, para acompanhar as proximas versoes', () => {
    expect(toStoredConfirmationTemplate(`  ${DEFAULT_CONFIRMATION_TEMPLATE}  `)).toBe('');
    expect(toStoredConfirmationTemplate(' Oi, [Nome] ')).toBe('Oi, [Nome]');
  });
});

describe('link do WhatsApp', () => {
  it('abre a conversa da cliente com a mensagem pronta', () => {
    expect(buildConfirmationWhatsAppUrl('+55 (11) 98765-4321', 'Oi, Ana! Às 14:00?'))
      .toBe('https://wa.me/5511987654321?text=Oi%2C%20Ana!%20%C3%80s%2014%3A00%3F');
  });

  it('codifica quebra de linha, & e emoji', () => {
    const url = buildConfirmationWhatsAppUrl('(11) 98765-4321', 'A & B\n😊');

    expect(url).toBe('https://wa.me/5511987654321?text=A%20%26%20B%0A%F0%9F%98%8A');
  });

  it.each([null, '', '+55 (11', '+1 202 555 0100'])('sem telefone valido nao ha link (%s)', (phone) => {
    expect(buildConfirmationWhatsAppUrl(phone, 'Oi')).toBeNull();
    expect(hasWhatsAppPhone(phone)).toBe(false);
  });
});

describe('situacao da confirmacao', () => {
  it('usa a situacao da API e calcula pelas datas quando ela falta', () => {
    expect(getConfirmationStatus({ confirmationStatus: 'sent' })).toBe('sent');
    expect(getConfirmationStatus({ confirmedAt: '2026-12-18T19:00:00.000Z' })).toBe('confirmed');
    expect(getConfirmationStatus({ confirmationSentAt: '2026-12-18T19:00:00.000Z' })).toBe('sent');
    expect(getConfirmationStatus({})).toBe('not_sent');
  });

  it('desfazer volta um passo', () => {
    expect(getUndoConfirmationState(appointment({
      confirmationStatus: 'confirmed',
      confirmationSentAt: '2026-12-18T18:00:00.000Z',
      confirmedAt: '2026-12-18T19:00:00.000Z',
    }))).toBe('sent');
    expect(getUndoConfirmationState(appointment({
      confirmationStatus: 'confirmed',
      confirmedAt: '2026-12-18T19:00:00.000Z',
    }))).toBe('not_sent');
    expect(getUndoConfirmationState(appointment({
      confirmationStatus: 'sent',
      confirmationSentAt: '2026-12-18T18:00:00.000Z',
    }))).toBe('not_sent');
  });

  it('o card so mostra confirmada em atendimento agendado', () => {
    expect(isConfirmedAppointment(appointment({ confirmationStatus: 'confirmed' }))).toBe(true);
    expect(isConfirmedAppointment(appointment({ confirmationStatus: 'confirmed', status: 'canceled' }))).toBe(false);
    expect(isConfirmedAppointment(appointment({ confirmationStatus: 'sent' }))).toBe(false);
  });

  it('a lista do dia tem so agendados que comecam naquele dia, por horario', () => {
    const list = [
      appointment({ id: 1, startAt: at(19, 15) }),
      appointment({ id: 2, startAt: at(19, 9) }),
      appointment({ id: 3, startAt: at(19, 10), status: 'canceled' }),
      appointment({ id: 4, startAt: at(19, 11), status: 'completed' }),
      appointment({ id: 5, startAt: at(18, 23) }),
      appointment({ id: 6, startAt: at(20, 9) }),
    ];

    expect(selectConfirmableAppointments(list, new Date(2026, 11, 19)).map((item) => item.id)).toEqual([2, 1]);
  });

  it('resume enviadas e confirmadas', () => {
    expect(summarizeConfirmations([
      appointment({ confirmationStatus: 'not_sent' }),
      appointment({ confirmationStatus: 'sent' }),
      appointment({ confirmationStatus: 'confirmed' }),
      appointment({ confirmationStatus: 'confirmed' }),
    ])).toEqual({ total: 4, sent: 1, confirmed: 2 });
  });
});

describe('entrada pela Agenda', () => {
  const section = (key, data) => ({ key, data });

  it('o botao fica no primeiro dia depois de hoje com atendimento agendado', () => {
    const sections = [
      section('2026-12-18', [appointment()]),
      section('2026-12-19', [appointment({ status: 'canceled' })]),
      section('2026-12-21', [appointment()]),
      section('2026-12-22', [appointment()]),
    ];

    expect(getConfirmationEntrySectionKey(sections, '2026-12-18')).toBe('2026-12-21');
  });

  it('sem dia adiante com agendado, nao ha botao', () => {
    const sections = [
      section('2026-12-18', [appointment()]),
      section('2026-12-19', [{ __placeholder: true, dateKey: '2026-12-19' }]),
    ];

    expect(getConfirmationEntrySectionKey(sections, '2026-12-18')).toBeNull();
    expect(getConfirmationEntrySectionKey([], '2026-12-18')).toBeNull();
  });
});
