import { getLoginErrorAlert } from '../loginErrors';

const apiError = (status, data) => ({ response: { status, data } });

const GENERIC = {
  title: 'Erro',
  message: 'Não foi possível fazer login agora. Tente novamente.',
};

describe('aviso de falha no login', () => {
  it('senha errada mostra a mensagem da API, nao "falha de conexao"', () => {
    expect(getLoginErrorAlert(apiError(400, { message: 'E-mail ou senha incorretos.' }))).toEqual({
      title: 'Login falhou',
      message: 'E-mail ou senha incorretos.',
    });
  });

  it('muitas tentativas mostra a mensagem da API', () => {
    const message = 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.';

    expect(getLoginErrorAlert(apiError(429, { message }))).toEqual({
      title: 'Muitas tentativas',
      message,
    });
  });

  it('funcionaria desativada continua vendo o motivo da API', () => {
    const message = 'Acesso desativado. Fale com a responsável pela conta.';

    expect(getLoginErrorAlert(apiError(403, { message }))).toEqual({
      title: 'Acesso desativado',
      message,
    });
  });

  it('usa um texto padrao quando 400 ou 429 chegam sem mensagem', () => {
    expect(getLoginErrorAlert(apiError(400, {}))).toEqual({
      title: 'Login falhou',
      message: 'E-mail ou senha incorretos.',
    });
    expect(getLoginErrorAlert(apiError(429, { message: '   ' }))).toEqual({
      title: 'Muitas tentativas',
      message: 'Aguarde alguns minutos e tente de novo.',
    });
  });

  it('403 sem motivo cai no aviso generico, como antes', () => {
    expect(getLoginErrorAlert(apiError(403, {}))).toEqual(GENERIC);
  });

  it.each([
    ['sem conexao', new Error('Network Error')],
    ['erro do servidor', apiError(500, { message: 'Erro no servidor.' })],
    ['resposta sem corpo', apiError(400, undefined)],
    ['nada', undefined],
  ])('%s mostra o aviso generico', (_case, error) => {
    const expected = _case === 'resposta sem corpo'
      ? { title: 'Login falhou', message: 'E-mail ou senha incorretos.' }
      : GENERIC;

    expect(getLoginErrorAlert(error)).toEqual(expected);
  });
});
