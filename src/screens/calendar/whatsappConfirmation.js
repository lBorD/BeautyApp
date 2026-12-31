// Confirmacao do atendimento pelo WhatsApp (#159, lBorD/api#85).
//
// Envio assistido: o app monta a mensagem e abre a conversa da cliente no
// WhatsApp; a dona so toca em enviar. Este modulo e puro (sem React), para a
// mensagem, o link e a situacao serem testados sem tela.
import { normalizeBrazilianPhone } from '../../features/clients/utils/clientContactLinks';

// O texto padrao fica no app: a API guarda '' quando a dona nao trocou a
// mensagem, entao mudar esta copia sai por OTA, sem deploy da API.
export const DEFAULT_CONFIRMATION_TEMPLATE = 'Oi, [Nome]! Tudo bem? Passando para confirmar seu horário de [Procedimentos] [Dia], às [Horário]. Posso confirmar? 😊';

// Mesmo limite da API.
export const CONFIRMATION_TEMPLATE_MAX_LENGTH = 1000;

// Os botoes "Inserir" do editor, na ordem em que aparecem.
export const CONFIRMATION_FIELDS = [
  { token: '[Nome]', label: 'Nome' },
  { token: '[Dia]', label: 'Dia' },
  { token: '[Horário]', label: 'Horário' },
  { token: '[Procedimentos]', label: 'Procedimentos' },
];

// Aceita o campo digitado a mao com outra caixa ou sem acento: [nome], [Horario].
const FIELD_PATTERN = /\[(nome|dia|hor[aá]rio|procedimentos?)\]/gi;

const WEEKDAYS = [
  { name: 'domingo', article: 'no' },
  { name: 'segunda-feira', article: 'na' },
  { name: 'terça-feira', article: 'na' },
  { name: 'quarta-feira', article: 'na' },
  { name: 'quinta-feira', article: 'na' },
  { name: 'sexta-feira', article: 'na' },
  { name: 'sábado', article: 'no' },
];

const pad = (value) => String(value).padStart(2, '0');

// Diferenca em dias de calendario, sem depender da hora nem de horario de verao.
const getCalendarDayDiff = (date, reference) => {
  const toUtcDay = (value) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  return Math.round((toUtcDay(date) - toUtcDay(reference)) / (24 * 60 * 60 * 1000));
};

export const formatDayMonth = (value) => {
  const date = new Date(value);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
};

export const getWeekdayName = (value) => WEEKDAYS[new Date(value).getDay()].name;

// [Dia] na mensagem, contado a partir de quando ela envia:
// "hoje (19/12)", "amanhã (20/12)" ou "na segunda-feira (22/12)".
export const formatConfirmationDay = (value, now = new Date()) => {
  const date = new Date(value);
  const diff = getCalendarDayDiff(date, now);
  const dayMonth = formatDayMonth(date);

  if (diff === 0) {
    return `hoje (${dayMonth})`;
  }

  if (diff === 1) {
    return `amanhã (${dayMonth})`;
  }

  const weekday = WEEKDAYS[date.getDay()];
  return `${weekday.article} ${weekday.name} (${dayMonth})`;
};

export const formatConfirmationTime = (value) => {
  const date = new Date(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// "Design", "Design e Henna", "Design, Henna e Buço".
export const formatServiceList = (names) => {
  const list = names.map((name) => String(name || '').trim()).filter(Boolean);

  if (list.length <= 1) {
    return list[0] || '';
  }

  return `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}`;
};

// O mesmo procedimento mais de uma vez (mae e filha, #148) sai uma vez so,
// com a contagem: "Maquiagem (2x)", e nao "Maquiagem e Maquiagem".
const groupRepeatedNames = (names) => {
  const counts = new Map();
  names.forEach((name) => counts.set(name, (counts.get(name) || 0) + 1));
  return [...counts.entries()].map(([name, count]) => (count > 1 ? `${name} (${count}x)` : name));
};

export const getConfirmationServiceNames = (appointment) => {
  const fromServices = Array.isArray(appointment?.services)
    ? appointment.services.map((service) => service?.serviceName || service?.name).filter(Boolean)
    : [];

  if (fromServices.length > 0) {
    return groupRepeatedNames(fromServices);
  }

  // Agendamento antigo, so com o nome juntado pela API ("A + B").
  return String(appointment?.serviceName || '')
    .split(' + ')
    .map((name) => name.trim())
    .filter(Boolean);
};

// Mensagem que vale para a conta: a da dona ou, se ela nao trocou, a padrao.
export const resolveConfirmationTemplate = (settings) => {
  const stored = typeof settings?.whatsappConfirmationTemplate === 'string'
    ? settings.whatsappConfirmationTemplate.trim()
    : '';

  return stored || DEFAULT_CONFIRMATION_TEMPLATE;
};

// O que gravar na API: '' quando o texto e o padrao, para ele acompanhar a
// copia padrao das proximas versoes do app.
export const toStoredConfirmationTemplate = (text) => {
  const trimmed = String(text || '').trim();
  return trimmed === DEFAULT_CONFIRMATION_TEMPLATE ? '' : trimmed;
};

// ---------------------------------------------------------------------------
// Varias mensagens (#159, ampliacao de 2026-12-23): a dona decide quantas
// mensagens tem e o nome de cada uma. O app comeca com uma so, a padrao. Mesmas
// regras da API (lBorD/api#85, `whatsappConfirmationTemplates`).
//
// `use`: 'default' = vale para todo atendimento (sempre ha uma);
// 'home' = sai sozinha no atendimento a domicilio; null = so quando ela
// escolher na hora.

export const MAX_CONFIRMATION_TEMPLATES = 5;
export const CONFIRMATION_TEMPLATE_NAME_MAX_LENGTH = 40;

// Nome da primeira mensagem, que ela pode trocar.
export const DEFAULT_CONFIRMATION_TEMPLATE_NAME = 'Padrão';

export const TEMPLATE_USE_OPTIONS = [
  { use: 'default', label: 'Todos os atendimentos (padrão)', hint: 'Vale para todo atendimento que não tiver outra mensagem.' },
  { use: 'home', label: 'Atendimentos a domicílio', hint: 'Vai sozinha quando o atendimento está marcado como a domicílio.' },
  { use: null, label: 'Só quando eu escolher', hint: 'Você troca para ela na hora de enviar.' },
];

export const getTemplateUseLabel = (use) => (
  TEMPLATE_USE_OPTIONS.find((option) => option.use === use)?.label || TEMPLATE_USE_OPTIONS[2].label
);

// As opcoes de "Usar para". A de domicilio so aparece para quem usa domicilio,
// ou para a mensagem que ja esta nesse papel (para ela poder tirar).
export const getTemplateUseOptions = ({ homeServiceEnabled = false, currentUse = null } = {}) => (
  TEMPLATE_USE_OPTIONS.filter((option) => (
    option.use !== 'home' || homeServiceEnabled || currentUse === 'home'
  ))
);

const isValidTemplate = (item) => Boolean(
  item
  && typeof item.id === 'string' && item.id
  && typeof item.name === 'string' && item.name.trim()
  && typeof item.text === 'string' && item.text.trim()
);

// As mensagens da conta. Sem lista salva, vem uma so, a padrao, com o texto
// unico que ela ja tinha salvo (se houver). As outras, ela cria.
export const resolveConfirmationTemplates = (settings) => {
  const stored = Array.isArray(settings?.whatsappConfirmationTemplates)
    ? settings.whatsappConfirmationTemplates.filter(isValidTemplate)
    : [];

  if (stored.some((item) => item.use === 'default')) {
    return stored.map((item) => ({ ...item, use: item.use ?? null }));
  }

  return [
    {
      id: 'padrao',
      name: DEFAULT_CONFIRMATION_TEMPLATE_NAME,
      text: resolveConfirmationTemplate(settings),
      use: 'default',
    },
  ];
};

// Qual mensagem sai para o atendimento: a de domicilio quando ele e a
// domicilio e existe uma; senao, a padrao.
export const pickTemplateForAppointment = (templates, appointment) => {
  const list = Array.isArray(templates) ? templates : [];
  const home = appointment?.isHomeService ? list.find((item) => item.use === 'home') : null;
  return home || list.find((item) => item.use === 'default') || list[0] || null;
};

// Texto do "Voltar ao texto padrao": so a mensagem padrao tem um. As outras
// sao dela, sem texto do app.
export const getDefaultTextForUse = (use) => (use === 'default' ? DEFAULT_CONFIRMATION_TEMPLATE : null);

export const createTemplateId = (templates, now = Date.now()) => {
  const ids = new Set((templates || []).map((item) => item.id));
  let attempt = 0;
  let id = `msg-${now.toString(36)}`;

  while (ids.has(id)) {
    attempt += 1;
    id = `msg-${now.toString(36)}-${attempt}`;
  }

  return id;
};

// Grava uma mensagem nova ou editada. Se ela vira a padrao ou a de domicilio,
// a que tinha esse papel antes passa a "so quando eu escolher". A padrao nao
// pode deixar de ser padrao por aqui: para trocar, ela escolhe outra como
// padrao. Devolve `{ templates }` ou `{ error }`.
export const saveTemplateInList = (templates, template) => {
  const list = Array.isArray(templates) ? templates : [];
  const name = String(template?.name || '').trim();
  const text = String(template?.text || '').trim();
  const use = template?.use ?? null;
  const current = list.find((item) => item.id === template?.id);

  if (!name) {
    return { error: 'Dê um nome para a mensagem.' };
  }

  if (name.length > CONFIRMATION_TEMPLATE_NAME_MAX_LENGTH) {
    return { error: `O nome pode ter até ${CONFIRMATION_TEMPLATE_NAME_MAX_LENGTH} letras.` };
  }

  if (!text) {
    return { error: 'A mensagem não pode ficar vazia.' };
  }

  if (text.length > CONFIRMATION_TEMPLATE_MAX_LENGTH) {
    return { error: `A mensagem pode ter até ${CONFIRMATION_TEMPLATE_MAX_LENGTH} letras.` };
  }

  if (current?.use === 'default' && use !== 'default') {
    return { error: 'Sempre precisa ter uma mensagem padrão. Para trocar, escolha outra mensagem como a padrão.' };
  }

  if (!current && list.length >= MAX_CONFIRMATION_TEMPLATES) {
    return { error: `Dá para ter até ${MAX_CONFIRMATION_TEMPLATES} mensagens.` };
  }

  const saved = { id: template.id, name, text, use };
  const others = list
    .filter((item) => item.id !== saved.id)
    .map((item) => (use && item.use === use ? { ...item, use: null } : item));

  return {
    templates: current
      ? list.map((item) => (item.id === saved.id ? saved : others.find((other) => other.id === item.id)))
      : [...others, saved],
  };
};

// O que gravar junto com a lista: a mensagem unica antiga
// (`whatsappConfirmationTemplate`) acompanha a padrao. Assim o app 1.11.x, ou
// um rollback do OTA para ele, manda o texto atual, e nao o de antes da lista.
export const buildTemplatesChanges = (templates) => {
  const main = (templates || []).find((item) => item.use === 'default');

  return {
    whatsappConfirmationTemplates: templates,
    whatsappConfirmationTemplate: toStoredConfirmationTemplate(main?.text),
  };
};

// Apaga uma mensagem. A padrao nao pode ser apagada.
export const removeTemplateFromList = (templates, id) => {
  const list = Array.isArray(templates) ? templates : [];
  const target = list.find((item) => item.id === id);

  if (!target) {
    return { templates: list };
  }

  if (target.use === 'default') {
    return { error: 'A mensagem padrão não pode ser apagada. Você pode mudar o nome e o texto dela.' };
  }

  return { templates: list.filter((item) => item.id !== id) };
};

export const fillConfirmationMessage = (template, appointment, now = new Date()) => {
  const values = {
    nome: String(appointment?.clientName || '').trim(),
    dia: appointment?.startAt ? formatConfirmationDay(appointment.startAt, now) : '',
    horario: appointment?.startAt ? formatConfirmationTime(appointment.startAt) : '',
    procedimentos: formatServiceList(getConfirmationServiceNames(appointment)),
  };

  return String(template || '').replace(FIELD_PATTERN, (match, field) => {
    const normalized = field.toLowerCase();

    if (normalized === 'nome') {
      return values.nome;
    }

    if (normalized === 'dia') {
      return values.dia;
    }

    return normalized.startsWith('hor') ? values.horario : values.procedimentos;
  });
};

// Link oficial do WhatsApp com a mensagem pronta. `null` quando o telefone
// falta ou nao e um numero brasileiro completo.
export const buildConfirmationWhatsAppUrl = (phone, message) => {
  const normalizedPhone = normalizeBrazilianPhone(phone);

  if (!normalizedPhone) {
    return null;
  }

  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
};

export const hasWhatsAppPhone = (phone) => normalizeBrazilianPhone(phone) !== null;

// Situacao: 'not_sent' | 'sent' | 'confirmed'. A API ja manda pronta; o
// calculo pelas datas cobre resposta antiga.
export const getConfirmationStatus = (appointment) => {
  if (appointment?.confirmationStatus) {
    return appointment.confirmationStatus;
  }

  if (appointment?.confirmedAt) {
    return 'confirmed';
  }

  return appointment?.confirmationSentAt ? 'sent' : 'not_sent';
};

export const isConfirmedAppointment = (appointment) => (
  appointment?.status === 'scheduled' && getConfirmationStatus(appointment) === 'confirmed'
);

// "Desfazer" volta um passo: confirmada -> enviada (se tinha saido pelo app)
// e enviada -> nao enviada.
export const getUndoConfirmationState = (appointment) => {
  if (getConfirmationStatus(appointment) === 'confirmed' && appointment?.confirmationSentAt) {
    return 'sent';
  }

  return 'not_sent';
};

const isSameLocalDay = (a, b) => getCalendarDayDiff(new Date(a), new Date(b)) === 0;

// So entram os agendados que comecam naquele dia, por horario. A consulta por
// janela da API tambem traz o atendimento que atravessa a meia-noite.
export const selectConfirmableAppointments = (appointments, day) => (
  (Array.isArray(appointments) ? appointments : [])
    .filter((item) => item?.status === 'scheduled' && !item.archivedAt && isSameLocalDay(item.startAt, day))
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
);

export const summarizeConfirmations = (appointments) => appointments.reduce((summary, item) => {
  const status = getConfirmationStatus(item);

  return {
    total: summary.total + 1,
    sent: summary.sent + (status === 'sent' ? 1 : 0),
    confirmed: summary.confirmed + (status === 'confirmed' ? 1 : 0),
  };
}, { total: 0, sent: 0, confirmed: 0 });

// Secao da Agenda que ganha o botao "Confirmar no WhatsApp": o primeiro dia
// depois de hoje que tem atendimento agendado. Em geral e amanha; num sabado,
// pode ser a segunda.
export const getConfirmationEntrySectionKey = (sections, todayKey) => {
  const section = (Array.isArray(sections) ? sections : []).find((item) => (
    item.key > todayKey
    && Array.isArray(item.data)
    && item.data.some((appointment) => appointment?.status === 'scheduled')
  ));

  return section ? section.key : null;
};
