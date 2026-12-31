import {
  buildServiceSnapshotMap,
  calculateDiscountAmount,
  calculateDiscountedTotal,
  formatDiscountLabel,
  getAppointmentTotal,
  getDiscountError,
  getInitialDiscount,
  hasCatalogPriceUpdate,
  parsePercentInput,
  resolveAppointmentServices,
  sanitizePercentInput,
} from '../appointmentPricing';

// Cenario de referencia: a cliente foi agendada em outubro, com o servico a
// R$ 80 / 60 min. Em novembro a tabela foi reajustada para R$ 100 / 90 min.
const snapshotRow = {
  id: 7,
  serviceId: 7,
  name: 'Maquiagem',
  serviceName: 'Maquiagem',
  price: 80,
  estimatedTime: 60,
};

const catalogService = {
  id: 7,
  name: 'Maquiagem',
  price: 100,
  estimatedTime: 90,
};

const otherCatalogService = {
  id: 9,
  name: 'Design de sobrancelha',
  price: 50,
  estimatedTime: 30,
};

describe('buildServiceSnapshotMap', () => {
  it('indexa pelo serviceId, nao pelo id da linha do snapshot', () => {
    const snapshotById = buildServiceSnapshotMap([{ id: 123, serviceId: 7, price: 80 }]);

    expect(snapshotById.get(7)).toEqual([{ id: 123, serviceId: 7, price: 80 }]);
    expect(snapshotById.has(123)).toBe(false);
  });

  it('cai no id quando o snapshot nao traz serviceId', () => {
    const snapshotById = buildServiceSnapshotMap([{ id: 7, price: 80 }]);

    expect(snapshotById.get(7)).toEqual([{ id: 7, price: 80 }]);
  });

  it('guarda cada ocorrencia do servico repetido, na ordem', () => {
    const snapshotById = buildServiceSnapshotMap([
      { id: 1, serviceId: 7, price: 80 },
      { id: 2, serviceId: 9, price: 50 },
      { id: 3, serviceId: 7, price: 90 },
    ]);

    expect(snapshotById.get(7).map((item) => item.price)).toEqual([80, 90]);
  });

  it('aceita lista vazia', () => {
    expect(buildServiceSnapshotMap().size).toBe(0);
  });
});

// Mae e filha na mesma maquiagem (#148): cada ocorrencia com o seu preco.
describe('servico repetido', () => {
  const snapshotById = buildServiceSnapshotMap([snapshotRow]);

  it('a ocorrencia que ja existia fica congelada e a nova usa o preco de hoje', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [7, 7],
      snapshotById,
      catalogServices: [catalogService],
    });

    expect(resolved.map((item) => item.price)).toEqual([80, 100]);
  });

  it('com as duas gravadas, nenhuma consulta o catalogo', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [7, 7],
      snapshotById: buildServiceSnapshotMap([snapshotRow, { ...snapshotRow, price: 85 }]),
      catalogServices: [catalogService],
    });

    expect(resolved.map((item) => item.price)).toEqual([80, 85]);
  });

  it('a oferta de preco de hoje olha so as ocorrencias que ja existiam', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [7, 7],
      snapshotById: buildServiceSnapshotMap([{ ...snapshotRow, price: 100, estimatedTime: 90 }]),
      catalogServices: [catalogService],
    })).toBe(false);
  });
});

describe('resolveAppointmentServices', () => {
  const snapshotById = buildServiceSnapshotMap([snapshotRow]);

  it('preserva o preco e a duracao combinados mesmo depois do reajuste', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [7],
      snapshotById,
      catalogServices: [catalogService],
    });

    expect(resolved).toHaveLength(1);
    expect(resolved[0].price).toBe(80);
    expect(resolved[0].estimatedTime).toBe(60);
  });

  it('adota o preco e a duracao de hoje sob refreshPrices', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [7],
      snapshotById,
      catalogServices: [catalogService],
      refreshPrices: true,
    });

    expect(resolved[0].price).toBe(100);
    expect(resolved[0].estimatedTime).toBe(90);
  });

  it('usa o catalogo para servico adicionado agora, sem tocar no que ja estava', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [7, 9],
      snapshotById,
      catalogServices: [catalogService, otherCatalogService],
    });

    expect(resolved.map((item) => item.price)).toEqual([80, 50]);
  });

  it('mantem o servico que saiu do catalogo, inclusive sob refreshPrices', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [7],
      snapshotById,
      catalogServices: [],
      refreshPrices: true,
    });

    expect(resolved).toHaveLength(1);
    expect(resolved[0].price).toBe(80);
    expect(resolved[0].name).toBe('Maquiagem');
  });

  it('preserva a ordem dos ids selecionados', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [9, 7],
      snapshotById,
      catalogServices: [catalogService, otherCatalogService],
    });

    expect(resolved.map((item) => Number(item.serviceId ?? item.id))).toEqual([9, 7]);
  });

  it('descarta id que nao existe nem no snapshot nem no catalogo', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: [7, 404],
      snapshotById,
      catalogServices: [catalogService],
    });

    expect(resolved).toHaveLength(1);
  });

  it('compara ids numericamente, tolerando string vinda do formulario', () => {
    const resolved = resolveAppointmentServices({
      serviceIds: ['7'],
      snapshotById,
      catalogServices: [catalogService],
    });

    expect(resolved[0].price).toBe(80);
  });

  it('nao quebra sem argumento nenhum', () => {
    expect(resolveAppointmentServices({})).toEqual([]);
  });
});

describe('hasCatalogPriceUpdate', () => {
  const snapshotById = buildServiceSnapshotMap([snapshotRow]);

  it('acusa divergencia de preco', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [7],
      snapshotById,
      catalogServices: [{ ...catalogService, estimatedTime: 60 }],
    })).toBe(true);
  });

  it('acusa divergencia so de duracao', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [7],
      snapshotById,
      catalogServices: [{ ...catalogService, price: 80 }],
    })).toBe(true);
  });

  it('fica quieto quando o catalogo nao mudou', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [7],
      snapshotById,
      catalogServices: [{ id: 7, name: 'Maquiagem', price: 80, estimatedTime: 60 }],
    })).toBe(false);
  });

  it('ignora diferenca de centavo abaixo do arredondamento', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [7],
      snapshotById,
      catalogServices: [{ id: 7, price: 80.004, estimatedTime: 60 }],
    })).toBe(false);
  });

  it('nao acusa servico adicionado agora, que ja nasce com o preco de hoje', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [9],
      snapshotById,
      catalogServices: [otherCatalogService],
    })).toBe(false);
  });

  it('nao acusa servico que saiu do catalogo, sem base de comparacao', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [7],
      snapshotById,
      catalogServices: [],
    })).toBe(false);
  });

  it('fica quieto em agendamento novo, sem snapshot', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [7],
      snapshotById: buildServiceSnapshotMap([]),
      catalogServices: [catalogService],
    })).toBe(false);
  });

  it('basta um servico divergente entre varios', () => {
    expect(hasCatalogPriceUpdate({
      serviceIds: [9, 7],
      snapshotById,
      catalogServices: [catalogService, otherCatalogService],
    })).toBe(true);
  });
});

// Mesmos exemplos dos criterios de aceite da API (lBorD/api#50).
describe('desconto do atendimento', () => {
  const nbsp = (value) => value.replace(/ /g, ' ');

  it('10% sobre R$ 120 abate R$ 12 e fecha em R$ 108', () => {
    const discount = { type: 'percent', value: 10 };
    expect(calculateDiscountAmount(120, discount)).toBe(12);
    expect(calculateDiscountedTotal(120, discount)).toBe(108);
  });

  it('R$ 20 sobre R$ 120 fecha em R$ 100', () => {
    expect(calculateDiscountedTotal(120, { type: 'amount', value: 20 })).toBe(100);
  });

  it('arredonda o percentual para o centavo, como o servidor', () => {
    const discount = { type: 'percent', value: 15 };
    expect(calculateDiscountAmount(99.99, discount)).toBe(15);
    expect(calculateDiscountedTotal(99.99, discount)).toBe(84.99);
  });

  it('meio centavo exato arredonda para cima, como o servidor', () => {
    expect(calculateDiscountAmount(7.5, { type: 'percent', value: 17.4 })).toBe(1.31);
    expect(calculateDiscountedTotal(7.5, { type: 'percent', value: 17.4 })).toBe(6.19);
  });

  it('sem desconto o total e a soma dos servicos', () => {
    expect(calculateDiscountAmount(120, null)).toBe(0);
    expect(calculateDiscountedTotal(120, null)).toBe(120);
  });

  it('desconto em % acompanha o preco de hoje e o em R$ fica', () => {
    expect(calculateDiscountedTotal(260, { type: 'percent', value: 10 })).toBe(234);
    expect(calculateDiscountedTotal(260, { type: 'amount', value: 20 })).toBe(240);
  });

  it('nunca deixa o total negativo na tela', () => {
    expect(calculateDiscountedTotal(120, { type: 'amount', value: 150 })).toBe(0);
  });

  it('avisa os mesmos limites que a API recusa', () => {
    expect(getDiscountError(120, null)).toBe('');
    expect(getDiscountError(120, { type: 'percent', value: 100 })).toBe('');
    expect(getDiscountError(120, { type: 'percent', value: 101 })).not.toBe('');
    expect(getDiscountError(120, { type: 'amount', value: 120 })).toBe('');
    expect(nbsp(getDiscountError(120, { type: 'amount', value: 130 }))).toContain('R$ 120,00');
    expect(getDiscountError(120, { type: 'amount', value: 0 })).not.toBe('');
  });

  it('le o desconto da API no formato do formulario', () => {
    expect(getInitialDiscount({ discount: { type: 'percent', value: 10, amount: 12 } }))
      .toEqual({ type: 'percent', value: 10 });
    expect(getInitialDiscount({ discount: null })).toBeNull();
    expect(getInitialDiscount({})).toBeNull();
  });

  it('o total do atendimento vem da API e cai no valor cheio quando nao ha', () => {
    expect(getAppointmentTotal({ price: 120, total: 108 })).toBe(108);
    expect(getAppointmentTotal({ price: 120 })).toBe(120);
  });

  it('mostra o desconto como % ou R$', () => {
    expect(formatDiscountLabel({ type: 'percent', value: 12.5 })).toBe('12,5%');
    expect(nbsp(formatDiscountLabel({ type: 'amount', value: 20 }))).toBe('R$ 20,00');
  });

  it('campo de % aceita virgula e ate duas casas', () => {
    expect(sanitizePercentInput('12.555')).toBe('12,55');
    expect(sanitizePercentInput('abc10')).toBe('10');
    expect(sanitizePercentInput('1000')).toBe('100');
    expect(parsePercentInput('12,5')).toBe(12.5);
    expect(parsePercentInput('')).toBe(0);
  });
});
