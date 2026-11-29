// Traduz a falha do login no aviso mostrado a quem tenta entrar (#136).
// A API explica o motivo em 400 (e-mail ou senha incorretos), 403 (acesso
// desativado) e 429 (muitas tentativas). Sem resposta da API, ou com erro do
// servidor, o problema nao e com o que a pessoa digitou.
const TITLES = {
  400: 'Login falhou',
  403: 'Acesso desativado',
  429: 'Muitas tentativas',
};

// Usado se a API responder sem mensagem. O 403 nao tem padrao: sem motivo da
// API, ele cai no aviso generico, como antes.
const FALLBACK_MESSAGES = {
  400: 'E-mail ou senha incorretos.',
  429: 'Aguarde alguns minutos e tente de novo.',
};

const GENERIC_ALERT = {
  title: 'Erro',
  message: 'Não foi possível fazer login agora. Tente novamente.',
};

export const getLoginErrorAlert = (error) => {
  const status = error?.response?.status;
  const title = TITLES[status];

  if (!title) {
    return GENERIC_ALERT;
  }

  // So confia no status quando o corpo veio da API (JSON). Uma pagina de erro de
  // proxy com 400 nao pode virar "e-mail ou senha incorretos".
  const { data } = error.response;
  if (!data || typeof data !== 'object') {
    return GENERIC_ALERT;
  }

  const apiMessage = typeof data.message === 'string' ? data.message.trim() : '';
  const message = apiMessage || FALLBACK_MESSAGES[status];

  return message ? { title, message } : GENERIC_ALERT;
};
