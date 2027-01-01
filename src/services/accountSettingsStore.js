import AsyncStorage from '@react-native-async-storage/async-storage';

const ACCOUNT_SETTINGS_KEY = 'accountSettings';

// Recursos opcionais que a dona liga em Configuracoes. Ficam desligados ate a
// API dizer o contrario: o app nunca oferece um recurso que ela nao ligou. A
// excecao e o que so mostra informacao, sem campo novo (ver abaixo).
export const DEFAULT_ACCOUNT_SETTINGS = Object.freeze({
  discountEnabled: false,
  flexibleDurationEnabled: false,
  // Como ajustar a duracao: true = digitar + regua, false = so digitar. Mesmo
  // padrao da API (lBorD/api#56).
  durationRulerEnabled: true,
  // Marcar atendimento a domicilio (lBorD/api#77).
  homeServiceEnabled: false,
  // Card "Faturado ate aqui" no Financeiro (#150, lBorD/api#82). Nasce ligado,
  // como na API: so mostra informacao, e a dona desliga se nao quiser ver.
  monthProgressEnabled: true,
  financeDisplay: Object.freeze({
    comparePreviousYear: true, monthlyChart: true, yearAccumulated: true, dayByDay: true,
    monthProgressSignals: true, monthProgressNetUpcoming: false, summaryNet: false,
    clientData: false, hideValues: false,
  }),
  // Confirmacao pelo WhatsApp (#159, lBorD/api#85). O texto vazio quer dizer
  // "a mensagem padrao do app" (ver calendar/whatsappConfirmation.js).
  whatsappConfirmationEnabled: false,
  whatsappConfirmationTemplate: '',
  // Varias mensagens (lBorD/api#85, ampliacao). Lista vazia = so a mensagem
  // padrao do app (ver resolveConfirmationTemplates).
  whatsappConfirmationTemplates: Object.freeze([]),
});

const SETTING_KEYS = Object.keys(DEFAULT_ACCOUNT_SETTINGS);

let currentSettings = DEFAULT_ACCOUNT_SETTINGS;
// Vira true na primeira leitura (cache ou API). Uma leitura de cache que
// chegue depois da resposta da API nao pode voltar ao valor velho.
let hasSettings = false;
// Muda a cada logout. Resposta que saiu antes dele e da conta anterior, e nao
// pode ser gravada depois.
let sessionGeneration = 0;
const listeners = new Set();

export const getAccountSettingsGeneration = () => sessionGeneration;

// Cada chave aceita so o tipo do seu padrao: liga/desliga, texto ou, para as
// mensagens, lista. Valor de outro tipo cai no padrao.
const hasDefaultType = (key, value) => (
  Array.isArray(DEFAULT_ACCOUNT_SETTINGS[key])
    ? Array.isArray(value)
    : typeof value === typeof DEFAULT_ACCOUNT_SETTINGS[key]
);

export const normalizeAccountSettings = (value) => SETTING_KEYS.reduce((settings, key) => {
  if (key === 'financeDisplay') {
    const source = value?.financeDisplay;
    settings.financeDisplay = Object.keys(DEFAULT_ACCOUNT_SETTINGS.financeDisplay).reduce((display, subkey) => ({
      ...display,
      [subkey]: typeof source?.[subkey] === 'boolean'
        ? source[subkey]
        : DEFAULT_ACCOUNT_SETTINGS.financeDisplay[subkey],
    }), {});
    return settings;
  }
  settings[key] = hasDefaultType(key, value?.[key]) ? value[key] : DEFAULT_ACCOUNT_SETTINGS[key];
  return settings;
}, {});

const emit = () => {
  listeners.forEach((listener) => listener(currentSettings));
};

export const getAccountSettings = () => currentSettings;

export const subscribeAccountSettings = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const setAccountSettings = async (value) => {
  currentSettings = normalizeAccountSettings(value);
  hasSettings = true;
  emit();

  try {
    await AsyncStorage.setItem(ACCOUNT_SETTINGS_KEY, JSON.stringify(currentSettings));
  } catch (error) {
    // Sem cache a agenda so abre com os recursos desligados ate a API responder.
  }

  return currentSettings;
};

// Ultima leitura guardada, para a agenda abrir com os recursos certos antes da
// rede responder (ou sem rede).
export const hydrateAccountSettings = async () => {
  if (hasSettings) {
    return currentSettings;
  }

  try {
    const stored = await AsyncStorage.getItem(ACCOUNT_SETTINGS_KEY);

    if (stored && !hasSettings) {
      currentSettings = normalizeAccountSettings(JSON.parse(stored));
      hasSettings = true;
      emit();
    }
  } catch (error) {
    // Cache ilegivel: fica o padrao ate a API responder.
  }

  return currentSettings;
};

// No logout: a proxima conta nao pode herdar os recursos desta.
export const clearAccountSettings = async () => {
  sessionGeneration += 1;
  currentSettings = DEFAULT_ACCOUNT_SETTINGS;
  hasSettings = false;
  emit();

  try {
    await AsyncStorage.removeItem(ACCOUNT_SETTINGS_KEY);
  } catch (error) {
    // Nada a fazer: a proxima leitura da API sobrescreve.
  }
};
