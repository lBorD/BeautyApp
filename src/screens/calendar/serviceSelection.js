// Selecao de procedimentos do agendamento com repeticao (#148, par da api#81).
// O mesmo servico pode entrar mais de uma vez: mae e filha na mesma maquiagem.
// `serviceIds` guarda uma entrada por ocorrencia, na ordem de exibicao, igual
// a API. As ocorrencias do mesmo servico ficam juntas.

// O mesmo teto da API: acima disso ela responde 400.
export const MAX_SERVICES_PER_APPOINTMENT = 20;

const isSameService = (first, second) => Number(first) === Number(second);

// As funcoes abaixo aceitam a lista de ids ou a de itens
// `{ serviceId, professionalId, payoutAmount }` das auxiliares (#122).
const getEntryServiceId = (entry) => (
  entry !== null && typeof entry === 'object' ? entry.serviceId : entry
);

export const countServiceOccurrences = (entries = [], serviceId) => entries
  .filter((entry) => isSameService(getEntryServiceId(entry), serviceId)).length;

export const canAddServiceOccurrence = (serviceIds = []) => (
  serviceIds.length < MAX_SERVICES_PER_APPOINTMENT
);

// Mais uma: entra logo depois da ultima ocorrencia do mesmo servico, para o
// resumo e o nome agrupado ficarem estaveis. Servico novo vai para o fim.
const findLastIndex = (entries, serviceId) => {
  let lastIndex = -1;
  entries.forEach((entry, index) => {
    if (isSameService(getEntryServiceId(entry), serviceId)) {
      lastIndex = index;
    }
  });
  return lastIndex;
};

export const addServiceOccurrence = (entries = [], serviceId, newEntry = serviceId) => {
  if (!canAddServiceOccurrence(entries)) {
    return entries;
  }

  const lastIndex = findLastIndex(entries, serviceId);

  if (lastIndex === -1) {
    return [...entries, newEntry];
  }

  return [...entries.slice(0, lastIndex + 1), newEntry, ...entries.slice(lastIndex + 1)];
};

// Uma a menos: sai a ultima ocorrencia. A API faz o mesmo pareamento, entao a
// primeira fica com o preco combinado.
export const removeServiceOccurrence = (entries = [], serviceId) => {
  const lastIndex = findLastIndex(entries, serviceId);

  return lastIndex === -1
    ? entries
    : [...entries.slice(0, lastIndex), ...entries.slice(lastIndex + 1)];
};

export const removeAllServiceOccurrences = (entries = [], serviceId) => entries
  .filter((entry) => !isSameService(getEntryServiceId(entry), serviceId));

// Uma linha por servico para a lista "No atendimento", na ordem em que o
// servico apareceu, com a quantidade e a soma de preco e duracao. A soma vem
// das ocorrencias ja resolvidas, porque a repeticao nova pode ter o preco de
// hoje e a antiga o preco combinado.
export const groupSelectedServices = (selectedServices = []) => {
  const groups = new Map();

  selectedServices.forEach((service) => {
    const id = Number(service.serviceId ?? service.id);
    const group = groups.get(id) || {
      id,
      name: service.name || service.serviceName || '',
      count: 0,
      price: 0,
      estimatedTime: 0,
    };

    groups.set(id, {
      ...group,
      count: group.count + 1,
      price: group.price + Number(service.price || 0),
      estimatedTime: group.estimatedTime + Number(service.estimatedTime || 0),
    });
  });

  return [...groups.values()].map((group) => ({
    ...group,
    price: Math.round(group.price * 100) / 100,
  }));
};

// Mesmo texto da API: "2x Maquiagem + Penteado".
export const formatServiceNames = (names = []) => {
  const counts = new Map();

  names.filter(Boolean).forEach((name) => {
    counts.set(name, (counts.get(name) || 0) + 1);
  });

  return [...counts.entries()]
    .map(([name, count]) => (count > 1 ? `${count}x ${name}` : name))
    .join(' + ');
};

// Auxiliares (#122, par da api#51). Cada ocorrencia tem quem faz:
// `professionalId = null` e a dona, sem repasse. O formulario guarda
// `serviceIds` e `serviceAssignments` alinhados pelo indice.
export const newServiceItem = (serviceId) => ({ serviceId, professionalId: null, payoutAmount: null });

export const buildServiceItems = (serviceIds = [], assignments = []) => serviceIds.map((serviceId, index) => {
  const professionalId = assignments[index]?.professionalId ?? null;

  return {
    serviceId,
    professionalId,
    payoutAmount: professionalId ? (assignments[index]?.payoutAmount ?? null) : null,
  };
});

export const splitServiceItems = (items = []) => ({
  serviceIds: items.map((item) => item.serviceId),
  serviceAssignments: items.map(({ professionalId, payoutAmount }) => ({ professionalId, payoutAmount })),
});

// Como o atendimento salvo chega ao formulario: o repasse volta como numero.
export const getAssignmentsFromServices = (services = []) => services.map((service) => {
  const professionalId = service.professionalId ?? null;
  const payout = service.payoutAmount;

  return {
    professionalId,
    payoutAmount: professionalId && payout !== null && payout !== undefined ? Number(payout) : null,
  };
});

// A sugestao e o ultimo repasse usado com aquela auxiliar naquele procedimento
// (decisao de 2026-12-03). Sem historico, ela digita.
export const getSuggestedPayout = (professional, serviceId) => {
  const value = professional?.lastPayouts?.[String(serviceId)];
  return value === null || value === undefined ? null : Number(value);
};

// O formato que a API le: so `services`, porque `serviceIds` junto faria
// a API ignorar quem faz cada procedimento.
export const buildServicesPayload = (items = []) => items.map(({ serviceId, professionalId, payoutAmount }) => ({
  serviceId,
  professionalId: professionalId ?? null,
  payoutAmount: professionalId ? payoutAmount : null,
}));

export const calculatePayoutTotal = (items = []) => items.reduce(
  (cents, item) => cents + (item.professionalId ? Math.round(Number(item.payoutAmount || 0) * 100) : 0),
  0,
) / 100;

// Primeira ocorrencia com auxiliar e sem repasse: a API recusaria.
export const findMissingPayoutIndex = (items = []) => items.findIndex((item) => (
  item.professionalId && (item.payoutAmount === null || item.payoutAmount === undefined)
));
