import { fetchAccountSettings, patchAccountSettings } from './private/accountAPI';
import {
  getAccountSettings,
  getAccountSettingsGeneration,
  setAccountSettings,
} from './accountSettingsStore';

// Conta as alteracoes feitas neste aparelho. Uma leitura que saiu antes de uma
// alteracao chega com o valor velho e e descartada.
let changeVersion = 0;

export const refreshAccountSettings = async () => {
  const versionAtStart = changeVersion;
  const generationAtStart = getAccountSettingsGeneration();
  const settings = await fetchAccountSettings();

  // Houve alteracao no meio do caminho, ou um logout (a resposta e da conta anterior).
  if (versionAtStart !== changeVersion || generationAtStart !== getAccountSettingsGeneration()) {
    return getAccountSettings();
  }

  return setAccountSettings(settings);
};

// Otimista: o interruptor responde na hora e volta se a API recusar.
export const changeAccountSetting = async (key, value) => changeAccountSettings({ [key]: value });

// Varias preferencias num PATCH so: ou entram todas, ou voltam todas.
export const changeAccountSettings = async (changes) => {
  changeVersion += 1;
  const generationAtStart = getAccountSettingsGeneration();
  const previous = getAccountSettings();
  const optimistic = { ...previous, ...changes };
  if (changes.financeDisplay && typeof changes.financeDisplay === 'object') {
    optimistic.financeDisplay = { ...previous.financeDisplay, ...changes.financeDisplay };
  }
  await setAccountSettings(optimistic);

  try {
    const saved = await patchAccountSettings(changes);

    if (generationAtStart !== getAccountSettingsGeneration()) {
      return getAccountSettings();
    }

    return await setAccountSettings(saved);
  } catch (error) {
    // Sessao expirada faz logout antes de chegar aqui: voltar ao valor anterior
    // gravaria as preferencias da conta que acabou de sair.
    if (generationAtStart === getAccountSettingsGeneration()) {
      await setAccountSettings(previous);
    }
    throw error;
  }
};
