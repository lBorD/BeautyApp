import { fetchAccountSettings, patchAccountSettings } from './private/accountAPI';
import { getAccountSettings, setAccountSettings } from './accountSettingsStore';

// Conta as alteracoes feitas neste aparelho. Uma leitura que saiu antes de uma
// alteracao chega com o valor velho e e descartada.
let changeVersion = 0;

export const refreshAccountSettings = async () => {
  const versionAtStart = changeVersion;
  const settings = await fetchAccountSettings();

  if (versionAtStart !== changeVersion) {
    return getAccountSettings();
  }

  return setAccountSettings(settings);
};

// Otimista: o interruptor responde na hora e volta se a API recusar.
export const changeAccountSetting = async (key, value) => {
  changeVersion += 1;
  const previous = getAccountSettings();
  await setAccountSettings({ ...previous, [key]: value });

  try {
    return await setAccountSettings(await patchAccountSettings({ [key]: value }));
  } catch (error) {
    await setAccountSettings(previous);
    throw error;
  }
};
