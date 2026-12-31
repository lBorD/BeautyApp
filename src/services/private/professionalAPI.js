import api from '../api';

// Auxiliares da dona (lBorD/api#51). A lista vem com `lastPayouts`
// ({ [serviceId]: valor }): o ultimo repasse de cada procedimento, usado como
// sugestao no agendamento. Cadastrar, renomear e remover e so da dona.
export const listProfessionals = async () => {
  const response = await api.get('/professionals');
  return Array.isArray(response.data) ? response.data : [];
};

export const createProfessional = async ({ name }) => {
  const response = await api.post('/professionals', { name });
  return response.data;
};

export const updateProfessional = async (id, { name }) => {
  const response = await api.patch(`/professionals/${id}`, { name });
  return response.data;
};

export const deleteProfessional = async (id) => {
  await api.delete(`/professionals/${id}`);
};
