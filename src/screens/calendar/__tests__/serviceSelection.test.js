import {
  MAX_SERVICES_PER_APPOINTMENT,
  addServiceOccurrence,
  canAddServiceOccurrence,
  countServiceOccurrences,
  formatServiceNames,
  groupSelectedServices,
  removeAllServiceOccurrences,
  removeServiceOccurrence,
  buildServiceItems,
  buildServicesPayload,
  calculatePayoutTotal,
  findMissingPayoutIndex,
  getAssignmentsFromServices,
  getSuggestedPayout,
  newServiceItem,
  splitServiceItems,
} from '../serviceSelection';

describe('serviceSelection', () => {
  it('conta as ocorrencias mesmo com id em texto', () => {
    expect(countServiceOccurrences([7, '7', 9], 7)).toBe(2);
    expect(countServiceOccurrences([9], 7)).toBe(0);
  });

  it('mais uma entra junto das outras do mesmo servico', () => {
    expect(addServiceOccurrence([7, 9], 7)).toEqual([7, 7, 9]);
    expect(addServiceOccurrence([7, 9], 12)).toEqual([7, 9, 12]);
    expect(addServiceOccurrence([], 7)).toEqual([7]);
  });

  it('respeita o limite da API', () => {
    const full = Array(MAX_SERVICES_PER_APPOINTMENT).fill(7);

    expect(canAddServiceOccurrence(full)).toBe(false);
    expect(addServiceOccurrence(full, 7)).toBe(full);
  });

  it('uma a menos tira a ultima ocorrencia e mantem a primeira', () => {
    expect(removeServiceOccurrence([7, 9, 7], 7)).toEqual([7, 9]);
    expect(removeServiceOccurrence([7], 7)).toEqual([]);
    expect(removeServiceOccurrence([9], 7)).toEqual([9]);
  });

  it('tirar o servico tira todas as ocorrencias', () => {
    expect(removeAllServiceOccurrences([7, 7, 9], 7)).toEqual([9]);
  });

  it('agrupa por servico somando preco e duracao de cada ocorrencia', () => {
    const groups = groupSelectedServices([
      { id: 7, name: 'Maquiagem', price: 80, estimatedTime: 60 },
      { id: 9, name: 'Penteado', price: 50.1, estimatedTime: 30 },
      { id: 7, name: 'Maquiagem', price: 100, estimatedTime: 90 },
    ]);

    expect(groups).toEqual([
      { id: 7, name: 'Maquiagem', count: 2, price: 180, estimatedTime: 150 },
      { id: 9, name: 'Penteado', count: 1, price: 50.1, estimatedTime: 30 },
    ]);
  });

  describe('auxiliares (#122)', () => {
    const ana = { id: 5, name: 'Ana', lastPayouts: { 7: 60 } };

    it('repetir com itens cria a ocorrencia nova com a dona', () => {
      const items = [{ serviceId: 7, professionalId: 5, payoutAmount: 60 }];

      expect(addServiceOccurrence(items, 7, newServiceItem(7))).toEqual([
        { serviceId: 7, professionalId: 5, payoutAmount: 60 },
        { serviceId: 7, professionalId: null, payoutAmount: null },
      ]);
      expect(removeServiceOccurrence(items, 7)).toEqual([]);
      expect(countServiceOccurrences(items, 7)).toBe(1);
    });

    it('monta e separa os itens alinhados pelo indice, sem repasse para a dona', () => {
      const items = buildServiceItems([7, 7], [
        { professionalId: null, payoutAmount: 40 },
        { professionalId: 5, payoutAmount: 60 },
      ]);

      expect(items).toEqual([
        { serviceId: 7, professionalId: null, payoutAmount: null },
        { serviceId: 7, professionalId: 5, payoutAmount: 60 },
      ]);
      expect(splitServiceItems(items)).toEqual({
        serviceIds: [7, 7],
        serviceAssignments: [
          { professionalId: null, payoutAmount: null },
          { professionalId: 5, payoutAmount: 60 },
        ],
      });
      // Formulario sem assignments (agendamento antigo): tudo da dona.
      expect(buildServiceItems([7], [])).toEqual([{ serviceId: 7, professionalId: null, payoutAmount: null }]);
    });

    it('le quem faz do atendimento salvo, com o repasse como numero', () => {
      expect(getAssignmentsFromServices([
        { serviceId: 7, professionalId: null, payoutAmount: null },
        { serviceId: 7, professionalId: 5, payoutAmount: '60.50' },
      ])).toEqual([
        { professionalId: null, payoutAmount: null },
        { professionalId: 5, payoutAmount: 60.5 },
      ]);
    });

    it('sugere o ultimo repasse daquela auxiliar naquele procedimento', () => {
      expect(getSuggestedPayout(ana, 7)).toBe(60);
      expect(getSuggestedPayout(ana, 9)).toBeNull();
      expect(getSuggestedPayout({ id: 6 }, 7)).toBeNull();
    });

    it('manda so services, com repasse apenas para auxiliar', () => {
      expect(buildServicesPayload([
        { serviceId: 7, professionalId: null, payoutAmount: 10 },
        { serviceId: 7, professionalId: 5, payoutAmount: 60 },
      ])).toEqual([
        { serviceId: 7, professionalId: null, payoutAmount: null },
        { serviceId: 7, professionalId: 5, payoutAmount: 60 },
      ]);
    });

    it('soma os repasses em centavos e acha o que ficou sem valor', () => {
      const items = [
        { serviceId: 7, professionalId: 5, payoutAmount: 0.1 },
        { serviceId: 9, professionalId: 6, payoutAmount: 0.2 },
        { serviceId: 3, professionalId: null, payoutAmount: null },
      ];

      expect(calculatePayoutTotal(items)).toBe(0.3);
      expect(findMissingPayoutIndex(items)).toBe(-1);
      expect(findMissingPayoutIndex([...items, { serviceId: 4, professionalId: 5, payoutAmount: null }])).toBe(3);
      // Repasse zero e valor informado.
      expect(findMissingPayoutIndex([{ serviceId: 4, professionalId: 5, payoutAmount: 0 }])).toBe(-1);
    });
  });

  it('agrupa o nome como a API', () => {
    expect(formatServiceNames(['Maquiagem', 'Penteado', 'Maquiagem'])).toBe('2x Maquiagem + Penteado');
    expect(formatServiceNames(['Maquiagem', null])).toBe('Maquiagem');
  });
});
