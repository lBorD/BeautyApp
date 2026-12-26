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

  it('mae e filha: o procedimento repetido sai uma vez, com a contagem', () => {
    const item = appointment({
      services: [
        { serviceName: 'Maquiagem' },
        { serviceName: 'Maquiagem' },
        { serviceName: 'Penteado' },
      ],
    });

    expect(getConfirmationServiceNames(item)).toEqual(['Maquiagem (2x)', 'Penteado']);
    expect(fillConfirmationMessage('[Procedimentos]', item, NOW)).toBe('Maquiagem (2x) e Penteado');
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

describe('varias mensagens', () => {
  const {
    TEMPLATE_USE_OPTIONS,
    createTemplateId,
    getDefaultTextForUse,
    getTemplateUseOptions,
    pickTemplateForAppointment,
    removeTemplateFromList,
    resolveConfirmationTemplates,
    saveTemplateInList,
  } = require('../whatsappConfirmation');

  // Nomes dados por ela: o app nao impoe nenhum.
  const studio = { id: 'padrao', name: 'Studio', text: 'Oi [Nome]', use: 'default' };
  const home = { id: 'domicilio', name: 'Domicílio', text: 'Chego [Dia]', use: 'home' };
  const lash = { id: 'msg-1', name: 'Lash', text: 'Venha sem rímel', use: null };

  it('sem lista salva vem uma mensagem so, a padrao, com o texto que ela ja tinha', () => {
    expect(resolveConfirmationTemplates({ whatsappConfirmationTemplate: 'Meu texto [Nome]' })).toEqual([
      { id: 'padrao', name: 'Padrão', text: 'Meu texto [Nome]', use: 'default' },
    ]);
    expect(resolveConfirmationTemplates({})).toEqual([
      { id: 'padrao', name: 'Padrão', text: DEFAULT_CONFIRMATION_TEMPLATE, use: 'default' },
    ]);
  });

  it('usa a lista salva quando ela tem a padrao', () => {
    expect(resolveConfirmationTemplates({ whatsappConfirmationTemplates: [studio, lash] })).toEqual([studio, lash]);
  });

  it('lista salva sem padrao cai na mensagem padrao', () => {
    expect(resolveConfirmationTemplates({ whatsappConfirmationTemplates: [lash] }).map((item) => item.id))
      .toEqual(['padrao']);
  });

  it('a opcao de domicilio so aparece para quem usa domicilio', () => {
    const uses = (options) => options.map((option) => option.use);

    expect(uses(getTemplateUseOptions({ homeServiceEnabled: false }))).toEqual(['default', null]);
    expect(uses(getTemplateUseOptions({ homeServiceEnabled: true }))).toEqual(['default', 'home', null]);
    // Desligou o domicilio depois: a mensagem que ja tinha o papel ainda mostra
    // a opcao, para ela poder tirar.
    expect(uses(getTemplateUseOptions({ homeServiceEnabled: false, currentUse: 'home' })))
      .toEqual(['default', 'home', null]);
    expect(getTemplateUseOptions()).toHaveLength(TEMPLATE_USE_OPTIONS.length - 1);
  });

  it('a domicilio usa a mensagem de domicilio; o resto, a padrao', () => {
    expect(pickTemplateForAppointment([studio, home], { isHomeService: true })).toBe(home);
    expect(pickTemplateForAppointment([studio, home], { isHomeService: false })).toBe(studio);
    expect(pickTemplateForAppointment([studio, lash], { isHomeService: true })).toBe(studio);
    expect(pickTemplateForAppointment([], {})).toBeNull();
  });

  it('mensagem nova entra no fim', () => {
    const { templates } = saveTemplateInList([studio, home], { id: 'msg-2', name: ' Retoque ', text: ' Oi ', use: null });

    expect(templates).toEqual([studio, home, { id: 'msg-2', name: 'Retoque', text: 'Oi', use: null }]);
  });

  it('escolher outra como padrao tira o papel da antiga', () => {
    const { templates } = saveTemplateInList([studio, home, lash], { ...lash, use: 'default' });

    expect(templates).toEqual([{ ...studio, use: null }, home, { ...lash, use: 'default' }]);
  });

  it('escolher outra como domicilio tira o papel da antiga', () => {
    const { templates } = saveTemplateInList([studio, home, lash], { ...lash, use: 'home' });

    expect(templates.map((item) => [item.id, item.use])).toEqual([
      ['padrao', 'default'],
      ['domicilio', null],
      ['msg-1', 'home'],
    ]);
  });

  it.each([
    ['sem nome', { ...lash, name: '  ' }, 'Dê um nome para a mensagem.'],
    ['sem texto', { ...lash, text: '' }, 'A mensagem não pode ficar vazia.'],
    ['nome longo', { ...lash, name: 'a'.repeat(41) }, 'O nome pode ter até 40 letras.'],
  ])('recusa mensagem %s', (_label, template, error) => {
    expect(saveTemplateInList([studio, lash], template)).toEqual({ error });
  });

  it('a padrao nao deixa de ser padrao pela edicao', () => {
    expect(saveTemplateInList([studio, home], { ...studio, use: null }).error).toMatch(/Sempre precisa ter/);
  });

  it('no maximo 5 mensagens', () => {
    const five = [studio, home, lash, { ...lash, id: 'a' }, { ...lash, id: 'b' }];
    expect(saveTemplateInList(five, { id: 'c', name: 'Nova', text: 'Oi', use: null }).error)
      .toBe('Dá para ter até 5 mensagens.');
    expect(saveTemplateInList(five, { ...lash, text: 'Editada' }).templates).toHaveLength(5);
  });

  it('apaga mensagem, menos a padrao', () => {
    expect(removeTemplateFromList([studio, home, lash], 'msg-1').templates).toEqual([studio, home]);
    expect(removeTemplateFromList([studio, home], 'padrao').error).toMatch(/não pode ser apagada/);
  });

  it('so a mensagem padrao tem texto do app para voltar', () => {
    expect(getDefaultTextForUse('default')).toBe(DEFAULT_CONFIRMATION_TEMPLATE);
    expect(getDefaultTextForUse('home')).toBeNull();
    expect(getDefaultTextForUse(null)).toBeNull();
  });

  it('id novo nao repete e segue o formato da API', () => {
    const id = createTemplateId([{ id: 'msg-abc' }], 1700000000000);
    expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
    expect(createTemplateId([{ id }], 1700000000000)).not.toBe(id);
  });
});

describe('compatibilidade com a mensagem unica antiga', () => {
  const { buildTemplatesChanges } = require('../whatsappConfirmation');

  it('grava junto o texto da mensagem padrao', () => {
    const templates = [
      { id: 'domicilio', name: 'Domicílio', text: 'Chego [Dia]', use: 'home' },
      { id: 'padrao', name: 'Studio', text: ' Te espero [Dia] ', use: 'default' },
    ];

    expect(buildTemplatesChanges(templates)).toEqual({
      whatsappConfirmationTemplates: templates,
      whatsappConfirmationTemplate: 'Te espero [Dia]',
    });
  });

  it('a padrao com o texto do app grava vazio, como o app 1.11', () => {
    expect(buildTemplatesChanges([
      { id: 'padrao', name: 'Studio', text: DEFAULT_CONFIRMATION_TEMPLATE, use: 'default' },
    ]).whatsappConfirmationTemplate).toBe('');
  });
});
