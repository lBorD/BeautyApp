import { useEffect, useState } from 'react';
import {
  getAccountSettings,
  hydrateAccountSettings,
  subscribeAccountSettings,
} from '../services/accountSettingsStore';

// Recursos opcionais da conta. Toda tela que usa este hook acompanha a mudanca
// feita em Configuracoes na hora, sem recarregar.
const useAccountSettings = () => {
  const [settings, setSettings] = useState(getAccountSettings);

  useEffect(() => {
    const unsubscribe = subscribeAccountSettings(setSettings);
    // Pode ter mudado entre a primeira renderizacao e a inscricao.
    setSettings(getAccountSettings());
    hydrateAccountSettings();

    return unsubscribe;
  }, []);

  return settings;
};

export default useAccountSettings;
