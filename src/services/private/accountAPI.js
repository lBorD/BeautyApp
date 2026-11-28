import api from '../api';

// Preferencias da conta (lBorD/api#56). A funcionaria le as da dona; so a dona altera.
export const fetchAccountSettings = async () => {
  const response = await api.get('/account/settings');
  return response.data;
};

export const patchAccountSettings = async (changes) => {
  const response = await api.patch('/account/settings', changes);
  return response.data;
};
