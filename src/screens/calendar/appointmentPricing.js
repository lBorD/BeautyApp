import { formatCurrency, isSameCurrencyAmount, roundCurrency } from '../../utils/currency';

// Preco e duracao de um agendamento ficam congelados no momento em que ele foi
// marcado: e a tabela `appointment_services` da API que guarda esse snapshot.
// Um reajuste anual de tabela nao pode reescrever o valor combinado com a
// cliente, nem na exibicao nem no que e salvo.
//
// Estas funcoes espelham o `resolveServicesForUpdate` do backend - o snapshot
// manda na edicao, e o catalogo vivo entra so para servico adicionado agora ou
// quando a usuaria pede o preco de hoje de proposito.

// Os snapshots de cada servico, na ordem do agendamento. E uma lista porque o
// mesmo servico pode aparecer mais de uma vez (#148), cada ocorrencia com o
// seu preco combinado.
export const buildServiceSnapshotMap = (snapshots = []) => snapshots.reduce((map, item) => {
  const serviceId = Number(item.serviceId ?? item.id);
  map.set(serviceId, [...(map.get(serviceId) || []), item]);
  return map;
}, new Map());

const findCatalogService = (catalogServices, serviceId) => catalogServices
  .find((item) => Number(item.id) === Number(serviceId));

// Mesmo pareamento da API: a 1a ocorrencia de um servico fica com o 1o
// snapshot dele, a 2a com o 2o, e assim por diante. Ocorrencia sem snapshot e
// a que foi adicionada agora.
const pairWithSnapshots = (serviceIds, snapshotById) => {
  const seen = new Map();

  return serviceIds.map((serviceId) => {
    const id = Number(serviceId);
    const position = seen.get(id) || 0;
    seen.set(id, position + 1);

    return { serviceId: id, snapshot: snapshotById.get(id)?.[position] || null };
  });
};

export const resolveAppointmentServices = ({
  serviceIds = [],
  snapshotById = new Map(),
  catalogServices = [],
  refreshPrices = false,
}) => pairWithSnapshots(serviceIds, snapshotById)
  .map(({ serviceId, snapshot }) => {
    const catalogService = findCatalogService(catalogServices, serviceId);

    // Servico que saiu do catalogo continua resolvendo pelo snapshot, inclusive
    // sob refreshPrices: adotar um reajuste nao pode sumir com o servico.
    return refreshPrices ? (catalogService || snapshot) : (snapshot || catalogService);
  })
  .filter(Boolean);

// Divergiu em preco ou duracao? Ocorrencia adicionada agora nao conta, porque
// ja nasce com o valor de hoje; servico fora do catalogo tambem nao, porque nao
// existe com o que comparar.
export const hasCatalogPriceUpdate = ({
  serviceIds = [],
  snapshotById = new Map(),
  catalogServices = [],
}) => pairWithSnapshots(serviceIds, snapshotById).some(({ serviceId, snapshot }) => {
  const catalogService = findCatalogService(catalogServices, serviceId);

  if (!snapshot || !catalogService) {
    return false;
  }

  return !isSameCurrencyAmount(snapshot.price, catalogService.price)
    || Number(snapshot.estimatedTime || 0) !== Number(catalogService.estimatedTime || 0);
});

// Desconto do atendimento. Espelha utils/appointmentDiscount.js da API: o
// servidor e quem grava, e estas funcoes so dao a previa na tela. O preco dos
// servicos (snapshot) nunca muda; o desconto sai da soma deles.
export const DISCOUNT_TYPES = ['amount', 'percent'];
export const MAX_DISCOUNT_PERCENT = 100;

const toCents = (value) => Math.round(Number(value || 0) * 100);

const hasDiscountValue = (discount) => Boolean(discount) && Number(discount.value) > 0;

// Mesma regra de arredondamento do servidor: percentual aplicado em centavos,
// com o % em centesimos de ponto para a conta ficar toda em inteiros (em ponto
// flutuante, R$ 7,50 com 17,4% dava R$ 1,30 em vez de R$ 1,31).
export const calculateDiscountAmount = (subtotal, discount) => {
  if (!hasDiscountValue(discount)) {
    return 0;
  }

  const discountCents = discount.type === 'percent'
    ? Math.round((toCents(subtotal) * toCents(discount.value)) / 10000)
    : toCents(discount.value);

  return discountCents / 100;
};

// Nunca negativo: com um desconto invalido ainda na tela, o sinal e o "falta
// pagar" nao podem virar numero sem sentido.
export const calculateDiscountedTotal = (subtotal, discount) => (
  Math.max(toCents(subtotal) - toCents(calculateDiscountAmount(subtotal, discount)), 0) / 100
);

// Os mesmos limites que a API devolve como 400, avisados antes de salvar.
export const getDiscountError = (subtotal, discount) => {
  if (!discount) {
    return '';
  }

  if (!hasDiscountValue(discount)) {
    return 'Informe o valor do desconto.';
  }

  if (discount.type === 'percent' && Number(discount.value) > MAX_DISCOUNT_PERCENT) {
    return 'O desconto em % vai até 100.';
  }

  if (discount.type === 'amount' && toCents(discount.value) > toCents(subtotal)) {
    return `O desconto passa do valor dos serviços (${formatCurrency(subtotal)}).`;
  }

  return '';
};

// O desconto como veio da API, no formato do formulario.
export const getInitialDiscount = (appointment) => {
  const discount = appointment?.discount;

  return discount && DISCOUNT_TYPES.includes(discount.type) && Number(discount.value) > 0
    ? { type: discount.type, value: Number(discount.value) }
    : null;
};

// O que a cliente paga. Atendimento lido antes da API conhecer desconto nao
// traz `total`, e nele o valor cheio e o total.
export const getAppointmentTotal = (appointment) => roundCurrency(
  Number(appointment?.total ?? appointment?.price ?? 0),
);

export const formatPercent = (value) => `${Number(value || 0).toLocaleString('pt-BR', {
  maximumFractionDigits: 2,
})}%`;

export const formatDiscountLabel = (discount) => (
  discount.type === 'percent' ? formatPercent(discount.value) : formatCurrency(discount.value)
);

// Campo de %: digitos e uma virgula, ate 3 digitos inteiros e 2 casas.
export const sanitizePercentInput = (text = '') => {
  const cleaned = String(text).replace(/[^\d.,]/g, '').replace(/\./g, ',');
  const [integerPart = '', ...decimalParts] = cleaned.split(',');
  const integer = integerPart.slice(0, 3);

  return cleaned.includes(',') ? `${integer},${decimalParts.join('').slice(0, 2)}` : integer;
};

export const parsePercentInput = (text = '') => {
  const value = Number(String(text).replace(',', '.'));
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
};

export const formatPercentInput = (value) => (
  Number(value || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2, useGrouping: false })
);
