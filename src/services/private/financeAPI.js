import api from '../api';

// Resumo mensal do Financeiro (lBorD/api#76): um item por mes, de `from` a
// `to` (YYYY-MM), no fuso de Sao Paulo. So a dona consulta.
export const fetchMonthlySummary = async ({ from, to }) => {
  const response = await api.get('/finance/monthly', { params: { from, to } });
  return response.data;
};
