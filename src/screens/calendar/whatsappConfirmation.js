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

export const getConfirmationServiceNames = (appointment) => {
  const fromServices = Array.isArray(appointment?.services)
    ? appointment.services.map((service) => service?.serviceName || service?.name).filter(Boolean)
    : [];

  if (fromServices.length > 0) {
    return fromServices;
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
