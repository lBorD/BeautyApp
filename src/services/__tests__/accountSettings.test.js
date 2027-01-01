jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

jest.mock('../private/accountAPI', () => ({
  fetchAccountSettings: jest.fn(),
  patchAccountSettings: jest.fn(),
}));

// O store guarda estado de modulo: cada teste comeca de um modulo novo.
const loadModules = () => {
  jest.resetModules();

  return {
    AsyncStorage: require('@react-native-async-storage/async-storage'),
    accountAPI: require('../private/accountAPI'),
    store: require('../accountSettingsStore'),
    service: require('../accountSettings'),
  };
};

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
};

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('preferencias da conta', () => {
  it('sem nada carregado, os recursos ficam desligados', () => {
    const { store } = loadModules();

    expect(store.getAccountSettings()).toEqual({
      discountEnabled: false,
      flexibleDurationEnabled: false,
      durationRulerEnabled: true,
      homeServiceEnabled: false,
      monthProgressEnabled: true,
      financeDisplay: { comparePreviousYear: true, monthlyChart: true, yearAccumulated: true, dayByDay: true, monthProgressSignals: true, monthProgressNetUpcoming: false, summaryNet: false, clientData: false, hideValues: false },
      whatsappConfirmationEnabled: false,
      whatsappConfirmationTemplate: '',
      whatsappConfirmationTemplates: [],
    });
  });

  it('completa com o padrao e ignora valor que nao e booleano', () => {
    const { store } = loadModules();

    expect(store.normalizeAccountSettings({
      discountEnabled: true,
      flexibleDurationEnabled: 'sim',
      legado: true,
    })).toEqual({
      discountEnabled: true,
      flexibleDurationEnabled: false,
      durationRulerEnabled: true,
      homeServiceEnabled: false,
      monthProgressEnabled: true,
      financeDisplay: { comparePreviousYear: true, monthlyChart: true, yearAccumulated: true, dayByDay: true, monthProgressSignals: true, monthProgressNetUpcoming: false, summaryNet: false, clientData: false, hideValues: false },
      whatsappConfirmationEnabled: false,
      whatsappConfirmationTemplate: '',
      whatsappConfirmationTemplates: [],
    });
  });


  it('normaliza cada preferência financeira e remove subchaves desconhecidas', () => {
    const { store } = loadModules();
    expect(store.normalizeAccountSettings({ financeDisplay: {
      comparePreviousYear: false, monthlyChart: 'sim', hideValues: true, antiga: true,
    } }).financeDisplay).toEqual({
      comparePreviousYear: false, monthlyChart: true, yearAccumulated: true, dayByDay: true,
      monthProgressSignals: true, monthProgressNetUpcoming: false, summaryNet: false,
      clientData: false, hideValues: true,
    });
    expect(store.normalizeAccountSettings({ financeDisplay: [] }).financeDisplay.hideValues).toBe(false);
  });

  it('as varias mensagens sao lista; outro tipo cai na lista vazia', () => {
    const { store } = loadModules();
    const list = [{ id: 'padrao', name: 'Studio', text: 'Oi', use: 'default' }];

    expect(store.normalizeAccountSettings({ whatsappConfirmationTemplates: list }).whatsappConfirmationTemplates)
      .toEqual(list);
    expect(store.normalizeAccountSettings({ whatsappConfirmationTemplates: 'x' }).whatsappConfirmationTemplates)
      .toEqual([]);
    expect(store.normalizeAccountSettings({ whatsappConfirmationTemplates: { a: 1 } }).whatsappConfirmationTemplates)
      .toEqual([]);
  });

  it('a confirmacao pelo WhatsApp nasce desligada e a mensagem e texto', () => {
    const { store } = loadModules();

    expect(store.getAccountSettings().whatsappConfirmationEnabled).toBe(false);
    expect(store.getAccountSettings().whatsappConfirmationTemplate).toBe('');
    expect(store.normalizeAccountSettings({
      whatsappConfirmationEnabled: true,
      whatsappConfirmationTemplate: 'Oi, [Nome]!',
    })).toEqual(expect.objectContaining({
      whatsappConfirmationEnabled: true,
      whatsappConfirmationTemplate: 'Oi, [Nome]!',
    }));
    expect(store.normalizeAccountSettings({
      whatsappConfirmationEnabled: 'sim',
      whatsappConfirmationTemplate: 42,
    })).toEqual(expect.objectContaining({
      whatsappConfirmationEnabled: false,
      whatsappConfirmationTemplate: '',
    }));
  });

  it('a regua nasce ligada e segue o que a dona escolheu', () => {
    const { store } = loadModules();

    expect(store.getAccountSettings().durationRulerEnabled).toBe(true);
    expect(store.normalizeAccountSettings({ durationRulerEnabled: false }).durationRulerEnabled).toBe(false);
    expect(store.normalizeAccountSettings({ durationRulerEnabled: 'nao' }).durationRulerEnabled).toBe(true);
  });

  it('o atendimento a domicilio nasce desligado e segue o que a dona escolheu', () => {
    const { store } = loadModules();

    expect(store.getAccountSettings().homeServiceEnabled).toBe(false);
    expect(store.normalizeAccountSettings({ homeServiceEnabled: true }).homeServiceEnabled).toBe(true);
    expect(store.normalizeAccountSettings({ homeServiceEnabled: 'sim' }).homeServiceEnabled).toBe(false);
  });

  it('o faturado ate aqui nasce ligado e segue o que a dona escolheu', () => {
    const { store } = loadModules();

    expect(store.getAccountSettings().monthProgressEnabled).toBe(true);
    expect(store.normalizeAccountSettings({ monthProgressEnabled: false }).monthProgressEnabled).toBe(false);
    // API antiga, sem a chave: fica o padrao, ligado.
    expect(store.normalizeAccountSettings({ discountEnabled: true }).monthProgressEnabled).toBe(true);
    expect(store.normalizeAccountSettings({ monthProgressEnabled: 'nao' }).monthProgressEnabled).toBe(true);
  });

  it('abre com a ultima leitura guardada no aparelho', async () => {
    const { AsyncStorage, store } = loadModules();
    AsyncStorage.getItem.mockResolvedValue(JSON.stringify({ discountEnabled: true }));

    await store.hydrateAccountSettings();

    expect(store.getAccountSettings().discountEnabled).toBe(true);
  });

  it('cache que chega depois da API nao volta ao valor velho', async () => {
    const { AsyncStorage, accountAPI, store, service } = loadModules();
    const cached = deferred();
    AsyncStorage.getItem.mockReturnValue(cached.promise);
    accountAPI.fetchAccountSettings.mockResolvedValue({
      discountEnabled: false,
      flexibleDurationEnabled: true,
    });

    const hydrating = store.hydrateAccountSettings();
    await service.refreshAccountSettings();
    cached.resolve(JSON.stringify({ discountEnabled: true }));
    await hydrating;

    expect(store.getAccountSettings()).toEqual({
      discountEnabled: false,
      flexibleDurationEnabled: true,
      durationRulerEnabled: true,
      homeServiceEnabled: false,
      monthProgressEnabled: true,
      financeDisplay: { comparePreviousYear: true, monthlyChart: true, yearAccumulated: true, dayByDay: true, monthProgressSignals: true, monthProgressNetUpcoming: false, summaryNet: false, clientData: false, hideValues: false },
      whatsappConfirmationEnabled: false,
      whatsappConfirmationTemplate: '',
      whatsappConfirmationTemplates: [],
    });
  });

  it('aplica a resposta da API e avisa quem acompanha', async () => {
    const { accountAPI, store, service } = loadModules();
    const listener = jest.fn();
    store.subscribeAccountSettings(listener);
    accountAPI.fetchAccountSettings.mockResolvedValue({
      discountEnabled: true,
      flexibleDurationEnabled: false,
    });

    await service.refreshAccountSettings();

    expect(listener).toHaveBeenLastCalledWith({
      discountEnabled: true,
      flexibleDurationEnabled: false,
      durationRulerEnabled: true,
      homeServiceEnabled: false,
      monthProgressEnabled: true,
      financeDisplay: { comparePreviousYear: true, monthlyChart: true, yearAccumulated: true, dayByDay: true, monthProgressSignals: true, monthProgressNetUpcoming: false, summaryNet: false, clientData: false, hideValues: false },
      whatsappConfirmationEnabled: false,
      whatsappConfirmationTemplate: '',
      whatsappConfirmationTemplates: [],
    });
  });

  it('descarta leitura que saiu antes de uma alteracao feita no aparelho', async () => {
    const { accountAPI, store, service } = loadModules();
    const reading = deferred();
    accountAPI.fetchAccountSettings.mockReturnValue(reading.promise);
    accountAPI.patchAccountSettings.mockResolvedValue({
      discountEnabled: true,
      flexibleDurationEnabled: false,
    });

    const refreshing = service.refreshAccountSettings();
    await service.changeAccountSetting('discountEnabled', true);
    reading.resolve({ discountEnabled: false, flexibleDurationEnabled: false });
    await refreshing;

    expect(store.getAccountSettings().discountEnabled).toBe(true);
  });

  it('liga na hora e fica com a resposta da API', async () => {
    const { accountAPI, store, service } = loadModules();
    const saving = deferred();
    accountAPI.patchAccountSettings.mockReturnValue(saving.promise);

    const changing = service.changeAccountSetting('flexibleDurationEnabled', true);
    await flushPromises();

    expect(store.getAccountSettings().flexibleDurationEnabled).toBe(true);
    expect(accountAPI.patchAccountSettings).toHaveBeenCalledWith({ flexibleDurationEnabled: true });

    saving.resolve({ discountEnabled: false, flexibleDurationEnabled: true });
    await changing;

    expect(store.getAccountSettings().flexibleDurationEnabled).toBe(true);
  });

  it('volta ao valor anterior quando a API recusa', async () => {
    const { accountAPI, store, service } = loadModules();
    accountAPI.patchAccountSettings.mockRejectedValue(new Error('offline'));

    await expect(service.changeAccountSetting('discountEnabled', true)).rejects.toThrow('offline');

    expect(store.getAccountSettings().discountEnabled).toBe(false);
  });

  it('sessao que expira durante a alteracao nao grava as preferencias da conta anterior', async () => {
    const { AsyncStorage, accountAPI, store, service } = loadModules();
    await store.setAccountSettings({ discountEnabled: true });
    const saving = deferred();
    accountAPI.patchAccountSettings.mockReturnValue(saving.promise);

    const changing = service.changeAccountSetting('flexibleDurationEnabled', true);
    await flushPromises();
    // O interceptor da API faz o logout antes de o erro chegar aqui.
    await store.clearAccountSettings();
    AsyncStorage.setItem.mockClear();
    saving.reject(new Error('Sessão expirada'));

    await expect(changing).rejects.toThrow('Sessão expirada');
    expect(store.getAccountSettings()).toEqual({
      discountEnabled: false,
      flexibleDurationEnabled: false,
      durationRulerEnabled: true,
      homeServiceEnabled: false,
      monthProgressEnabled: true,
      financeDisplay: { comparePreviousYear: true, monthlyChart: true, yearAccumulated: true, dayByDay: true, monthProgressSignals: true, monthProgressNetUpcoming: false, summaryNet: false, clientData: false, hideValues: false },
      whatsappConfirmationEnabled: false,
      whatsappConfirmationTemplate: '',
      whatsappConfirmationTemplates: [],
    });
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });

  it('leitura que chega depois do logout e descartada', async () => {
    const { accountAPI, store, service } = loadModules();
    const reading = deferred();
    accountAPI.fetchAccountSettings.mockReturnValue(reading.promise);

    const refreshing = service.refreshAccountSettings();
    await store.clearAccountSettings();
    reading.resolve({ discountEnabled: true, flexibleDurationEnabled: true });
    await refreshing;

    expect(store.getAccountSettings().discountEnabled).toBe(false);
  });

  it('logout volta ao padrao e apaga o cache', async () => {
    const { AsyncStorage, store } = loadModules();
    await store.setAccountSettings({ discountEnabled: true });

    await store.clearAccountSettings();

    expect(store.getAccountSettings().discountEnabled).toBe(false);
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('accountSettings');
  });
});

describe('varias preferencias de uma vez', () => {
  it('mescla uma subchave financeira sem perder as outras e envia PATCH parcial', async () => {
    const { accountAPI, store, service } = loadModules();
    accountAPI.patchAccountSettings.mockImplementation(async (changes) => ({
      ...store.getAccountSettings(),
      financeDisplay: { ...store.getAccountSettings().financeDisplay, ...changes.financeDisplay },
    }));

    await service.changeAccountSettings({ financeDisplay: { hideValues: true } });

    expect(accountAPI.patchAccountSettings).toHaveBeenCalledWith({ financeDisplay: { hideValues: true } });
    expect(store.getAccountSettings().financeDisplay).toEqual(expect.objectContaining({
      hideValues: true,
      monthlyChart: true,
    }));
  });

  it('manda as duas num PATCH so e volta as duas se a API recusar', async () => {
    const { accountAPI, store, service } = loadModules();
    accountAPI.patchAccountSettings.mockRejectedValue(new Error('400'));

    await expect(service.changeAccountSettings({
      whatsappConfirmationTemplates: [{ id: 'padrao', name: 'Studio', text: 'Oi', use: 'default' }],
      whatsappConfirmationTemplate: 'Oi',
    })).rejects.toThrow('400');

    expect(accountAPI.patchAccountSettings).toHaveBeenCalledTimes(1);
    expect(accountAPI.patchAccountSettings).toHaveBeenCalledWith({
      whatsappConfirmationTemplates: [{ id: 'padrao', name: 'Studio', text: 'Oi', use: 'default' }],
      whatsappConfirmationTemplate: 'Oi',
    });
    expect(store.getAccountSettings().whatsappConfirmationTemplates).toEqual([]);
    expect(store.getAccountSettings().whatsappConfirmationTemplate).toBe('');
  });
});
