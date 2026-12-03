import {
  MAX_SERVICES_PER_APPOINTMENT,
  addServiceOccurrence,
  canAddServiceOccurrence,
  countServiceOccurrences,
  formatServiceNames,
  groupSelectedServices,
  removeAllServiceOccurrences,
  removeServiceOccurrence,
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

  it('agrupa o nome como a API', () => {
    expect(formatServiceNames(['Maquiagem', 'Penteado', 'Maquiagem'])).toBe('2x Maquiagem + Penteado');
    expect(formatServiceNames(['Maquiagem', null])).toBe('Maquiagem');
  });
});
