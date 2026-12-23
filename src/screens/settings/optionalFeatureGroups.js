// Recursos opcionais agrupados pela tela onde aparecem (#150). Cada grupo vira
// um bloco retratil em Configuracoes (#159): fechado, mostra so o nome da tela
// e quantos recursos estao ligados.
export const FEATURE_GROUPS = [
  {
    key: 'agenda',
    title: 'Agenda',
    icon: 'calendar',
    hint: 'Vale também para quem agenda com você.',
    features: [
      {
        key: 'discountEnabled',
        title: 'Desconto',
        description: 'Aplicar desconto em R$ ou % ao agendar.',
      },
      {
        key: 'flexibleDurationEnabled',
        title: 'Duração flexível',
        description: 'Ajustar o tempo de um atendimento sem mudar o serviço.',
      },
      {
        key: 'homeServiceEnabled',
        title: 'Atendimento a domicílio',
        description: 'Marcar no agendamento quando é na casa da cliente. A agenda mostra um carrinho.',
      },
      {
        key: 'whatsappConfirmationEnabled',
        title: 'Confirmação pelo WhatsApp',
        description: 'Mandar a confirmação do próximo dia com a mensagem pronta, cliente por cliente. Diferente dos outros, só aparece para você, porque abre o seu WhatsApp.',
      },
    ],
  },
  {
    key: 'finance',
    title: 'Financeiro',
    icon: 'cash',
    hint: 'Só você vê o Financeiro.',
    features: [
      {
        key: 'monthProgressEnabled',
        title: 'Faturado até aqui',
        description: 'Mostrar quanto já foi feito no mês e quanto ainda falta.',
      },
    ],
  },
];

// "Nenhum ligado", "1 ligado", "2 de 4 ligados".
export const getGroupSummary = (group, settings) => {
  const total = group.features.length;
  const enabled = group.features.filter((feature) => settings?.[feature.key] === true).length;

  if (enabled === 0) {
    return 'Nenhum ligado';
  }

  if (total === 1) {
    return 'Ligado';
  }

  return enabled === 1 ? `1 de ${total} ligado` : `${enabled} de ${total} ligados`;
};
