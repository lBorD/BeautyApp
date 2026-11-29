jest.mock('../authStorage', () => ({
  getAuthToken: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('../sessionManager', () => ({
  logout: jest.fn(() => Promise.resolve()),
  createSessionExpiredError: jest.fn((error) => Object.assign(new Error('Sessão expirada'), { cause: error })),
}));

const BASE_URL = 'https://api-h1hk.onrender.com';

// Garante que o login nunca passa pelo logout automatico: e o que deixa a tela de
// login mostrar o motivo que a API mandou (#136).
const loadInterceptor = () => {
  jest.resetModules();
  const api = require('../api').default;
  const sessionManager = require('../sessionManager');
  const rejected = api.interceptors.response.handlers[0].rejected;

  return { rejected, sessionManager };
};

const responseError = (url, status, data) => ({
  config: { baseURL: BASE_URL, url },
  response: { status, data },
});

describe('interceptor de resposta no login', () => {
  it.each([
    [400, { message: 'E-mail ou senha incorretos.' }],
    [403, { message: 'Acesso desativado. Fale com a responsável pela conta.' }],
    [429, { message: 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.' }],
    [401, { message: 'Token inválido ou expirado, faça login novamente.' }],
  ])('devolve o erro %s do login intacto, sem logout', async (status, data) => {
    const { rejected, sessionManager } = loadInterceptor();
    const error = responseError('/auth/login', status, data);

    await expect(rejected(error)).rejects.toBe(error);
    expect(sessionManager.logout).not.toHaveBeenCalled();
  });

  it('fora do login, token expirado continua levando ao logout', async () => {
    const { rejected, sessionManager } = loadInterceptor();
    const error = responseError('/clients/search', 401, { message: 'Token inválido ou expirado.' });

    await expect(rejected(error)).rejects.toThrow('Sessão expirada');
    expect(sessionManager.logout).toHaveBeenCalledWith({ reason: 'expired' });
  });
});
