// Selecao de procedimentos do agendamento com repeticao (#148, par da api#81).
// O mesmo servico pode entrar mais de uma vez: mae e filha na mesma maquiagem.
// `serviceIds` guarda uma entrada por ocorrencia, na ordem de exibicao, igual
// a API. As ocorrencias do mesmo servico ficam juntas.

// O mesmo teto da API: acima disso ela responde 400.
export const MAX_SERVICES_PER_APPOINTMENT = 20;

const isSameService = (first, second) => Number(first) === Number(second);

export const countServiceOccurrences = (serviceIds = [], serviceId) => serviceIds
  .filter((id) => isSameService(id, serviceId)).length;

export const canAddServiceOccurrence = (serviceIds = []) => (
  serviceIds.length < MAX_SERVICES_PER_APPOINTMENT
);

// Mais uma: entra logo depois da ultima ocorrencia do mesmo servico, para o
// resumo e o nome agrupado ficarem estaveis. Servico novo vai para o fim.
export const addServiceOccurrence = (serviceIds = [], serviceId) => {
  if (!canAddServiceOccurrence(serviceIds)) {
    return serviceIds;
  }

  let lastIndex = -1;
  serviceIds.forEach((id, index) => {
    if (isSameService(id, serviceId)) {
      lastIndex = index;
    }
  });

  if (lastIndex === -1) {
    return [...serviceIds, serviceId];
  }

  return [...serviceIds.slice(0, lastIndex + 1), serviceId, ...serviceIds.slice(lastIndex + 1)];
};

// Uma a menos: sai a ultima ocorrencia. A API faz o mesmo pareamento, entao a
// primeira fica com o preco combinado.
export const removeServiceOccurrence = (serviceIds = [], serviceId) => {
  let lastIndex = -1;
  serviceIds.forEach((id, index) => {
    if (isSameService(id, serviceId)) {
      lastIndex = index;
    }
  });

  return lastIndex === -1
    ? serviceIds
    : [...serviceIds.slice(0, lastIndex), ...serviceIds.slice(lastIndex + 1)];
};

export const removeAllServiceOccurrences = (serviceIds = [], serviceId) => serviceIds
  .filter((id) => !isSameService(id, serviceId));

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
