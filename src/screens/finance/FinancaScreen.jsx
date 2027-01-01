import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import colors from '../../constants/colors';
import useAccountSettings from '../../hooks/useAccountSettings';
import useScreenTopPadding from '../../hooks/useScreenTopPadding';
import { isSessionExpiredError } from '../../services/sessionManager';
import { listAppointments } from '../../services/private/appointmentAPI';
import { fetchMonthlySummary } from '../../services/private/financeAPI';
import { getAppointmentTotal } from '../calendar/appointmentPricing';
import MonthlyBarChart from './MonthlyBarChart';
import { getSharedFontSize } from './sharedFontSize';
import { changeAccountSettings } from '../../services/accountSettings';
import {
  CHART_METRICS,
  MONTH_LONG_LABELS,
  MONTH_SHORT_LABELS,
  buildMonthProgress,
  buildYearComparison,
  calculateAverageVariation,
  calculateVariation,
  formatVariation,
  getDefaultMonthIndex,
  getSummaryRange,
  getYearToDateLastMonthIndex,
  hasAnyMovement,
  stepMonth,
  sumPeriod,
} from './financeMetrics';

const VALID_FINANCE_STATUSES = ['scheduled', 'completed'];
const MIN_YEAR = 2020;

const statusLabels = {
  scheduled: 'Agendado',
  completed: 'Concluído',
};

let currencyValuesHidden = false;
const formatCurrency = (value = 0) => (currencyValuesHidden ? 'R$ ••••' : Number(value || 0).toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL',
}));

const formatCount = (value = 0) => String(Number(value || 0));

const roundCurrency = (value = 0) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

const startOfDay = (date) => {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
};

const endOfDay = (date) => {
  const result = new Date(date);
  result.setHours(23, 59, 59, 999);
  return result;
};

const startOfMonth = (date) => {
  const result = new Date(date);
  result.setDate(1);
  result.setHours(0, 0, 0, 0);
  return result;
};

const endOfMonth = (date) => {
  const result = new Date(date);
  result.setMonth(result.getMonth() + 1, 0);
  result.setHours(23, 59, 59, 999);
  return result;
};

const addMonths = (date, months) => {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
};

const isNotCanceled = (appointment) => appointment.status !== 'canceled';

const isValidFinanceAppointment = (appointment) => (
  isNotCanceled(appointment) && VALID_FINANCE_STATUSES.includes(appointment.status)
);

const getAppointmentDate = (appointment) => new Date(appointment.startAt);

const isInRange = (appointment, from, to) => {
  const time = getAppointmentDate(appointment).getTime();
  return Number.isFinite(time) && time >= from.getTime() && time <= to.getTime();
};

const getPositiveCurrencyValue = (value = 0) => {
  const numericValue = Number(value || 0);
  return Number.isFinite(numericValue) ? Math.max(numericValue, 0) : 0;
};

// O que a cliente paga: com desconto, o total; sem, o valor cheio.
const getAppointmentTotalValue = (appointment) => getPositiveCurrencyValue(getAppointmentTotal(appointment));

const getRemainingAmount = (appointment) => (
  Math.max(
    getAppointmentTotalValue(appointment) - getPositiveCurrencyValue(appointment.depositAmount),
    0,
  )
);

const getAppointmentServiceName = (appointment) => {
  if (appointment.serviceName) {
    return appointment.serviceName;
  }

  if (!Array.isArray(appointment.services)) {
    return 'Serviço';
  }

  return appointment.services
    .map((service) => service.serviceName || service.name)
    .filter(Boolean)
    .join(' + ') || 'Serviço';
};

const formatAppointmentDate = (value) => new Date(value).toLocaleDateString('pt-BR', {
  day: '2-digit',
  month: '2-digit',
});

const formatAppointmentTime = (value) => new Date(value).toLocaleTimeString('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
});

const sumFinancials = (appointments) => {
  const totals = appointments.reduce((acc, appointment) => {
    const price = getAppointmentTotalValue(appointment);
    const depositAmount = getPositiveCurrencyValue(appointment.depositAmount);

    return {
      total: acc.total + price,
      deposit: acc.deposit + depositAmount,
      remaining: acc.remaining + Math.max(price - depositAmount, 0),
    };
  }, { total: 0, deposit: 0, remaining: 0 });

  return {
    total: roundCurrency(totals.total),
    deposit: roundCurrency(totals.deposit),
    remaining: roundCurrency(totals.remaining),
  };
};

const formatMonthLabel = (date) => date.toLocaleDateString('pt-BR', {
  month: 'long',
  year: 'numeric',
});

const sortAppointmentsByDate = (items) => [...items].sort(
  (first, second) => new Date(first.startAt).getTime() - new Date(second.startAt).getTime(),
);

const getTopPendingAppointment = (appointments) => appointments.reduce((selected, appointment) => {
  if (!selected || getRemainingAmount(appointment) > getRemainingAmount(selected)) {
    return appointment;
  }

  return selected;
}, null);

const buildInsight = ({ title, subtitle, totals, appointments, emptyText }) => {
  const sortedAppointments = sortAppointmentsByDate(appointments);
  const topPendingAppointment = getTopPendingAppointment(sortedAppointments);
  const averageTicket = appointments.length > 0 ? totals.total / appointments.length : 0;
  const paidPercent = totals.total > 0
    ? Math.min(Math.round((totals.deposit / totals.total) * 100), 100)
    : 0;
  const now = Date.now();
  const nextAppointment = sortedAppointments.find((appointment) => (
    new Date(appointment.startAt).getTime() >= now
  )) || null;

  return {
    title,
    subtitle,
    totals,
    appointments: sortedAppointments,
    emptyText,
    averageTicket,
    paidPercent,
    topPendingAppointment,
    nextAppointment,
  };
};

const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

// Verde e vermelho mais escuros que os da paleta: texto de 11pt precisa de
// contraste de 4,5:1 sobre branco.
const variationColors = {
  up: 'rgba(46, 125, 50, 1)',
  down: 'rgba(198, 40, 40, 1)',
};

const VariationBadge = ({ variation }) => {
  const color = variationColors[variation.kind] || colors.darkGray;
  const icon = variation.kind === 'up'
    ? 'arrow-up'
    : variation.kind === 'down' ? 'arrow-down' : null;

  return (
    <View style={[styles.variationBadge, { borderColor: color }]}>
      {icon ? <Ionicons name={icon} size={11} color={color} /> : null}
      <Text style={[styles.variationText, { color }]}>{formatVariation(variation)}</Text>
    </View>
  );
};

// Ticket medio sem atendimento nao existe: mostra "—" em vez de R$ 0,00.
const formatAverage = (value, count) => (Number(count || 0) > 0 ? formatCurrency(value) : '—');

// Um numero do mes escolhido, com o mesmo mes do ano anterior embaixo. O
// rodape quebra linha em tela estreita em vez de cortar o valor anterior.
const ComparisonCell = ({ label, value, previousText, variation }) => (
  <View style={styles.comparisonCell}>
    <Text style={styles.comparisonLabel}>{label}</Text>
    <Text style={styles.comparisonValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
      {value}
    </Text>
    <View style={styles.comparisonFooter}>
      <VariationBadge variation={variation} />
      <Text style={styles.comparisonPrevious}>{previousText}</Text>
    </View>
  </View>
);

// Linha do acumulado: ano escolhido x anterior no mesmo periodo.
const PeriodRow = ({ label, value, previousText, variation }) => (
  <View style={styles.periodRow}>
    <Text style={styles.periodLabel}>{label}</Text>
    <View style={styles.periodValues}>
      <Text style={styles.periodCurrent} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
      <View style={styles.periodFooter}>
        <Text style={styles.periodPrevious}>{previousText}</Text>
        <VariationBadge variation={variation} />
      </View>
    </View>
  </View>
);

const MetricRow = ({ label, value, detail, onPress }) => (
  <TouchableOpacity
    style={styles.metricRow}
    activeOpacity={0.82}
    onPress={onPress}
    disabled={!onPress}
    accessibilityRole={onPress ? 'button' : undefined}
  >
    <View style={styles.metricTextArea}>
      <Text style={styles.metricLabel}>{label}</Text>
      {detail ? <Text style={styles.metricDetail}>{detail}</Text> : null}
    </View>
    <View style={styles.metricValueArea}>
      <Text style={styles.metricValue}>{value}</Text>
      {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.darkGray} /> : null}
    </View>
  </TouchableOpacity>
);

const DetailMetric = ({ label, value }) => (
  <View style={styles.detailMetric}>
    <Text style={styles.detailMetricLabel}>{label}</Text>
    <Text style={styles.detailMetricValue}>{value}</Text>
  </View>
);

const AppointmentDetailRow = ({ appointment }) => {
  const remainingAmount = getRemainingAmount(appointment);

  return (
    <View style={styles.appointmentRow}>
      <View style={styles.appointmentHeader}>
        <Text style={styles.appointmentClient}>{appointment.clientName || 'Cliente'}</Text>
        <Text style={styles.appointmentDate}>
          {formatAppointmentDate(appointment.startAt)} às {formatAppointmentTime(appointment.startAt)}
        </Text>
      </View>
      <Text style={styles.appointmentService}>{getAppointmentServiceName(appointment)}</Text>
      <View style={styles.appointmentFinanceRow}>
        <Text style={styles.appointmentFinanceText}>Total {formatCurrency(getAppointmentTotalValue(appointment))}</Text>
        <Text style={styles.appointmentFinanceText}>Sinal {formatCurrency(appointment.depositAmount)}</Text>
        <Text style={styles.appointmentFinanceText}>Falta {formatCurrency(remainingAmount)}</Text>
      </View>
      <Text style={styles.appointmentStatus}>{statusLabels[appointment.status] || appointment.status}</Text>
    </View>
  );
};

const InsightModal = ({ insight, onClose }) => (
  <Modal visible={!!insight} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.modalOverlay}>
      <View style={styles.modalContent}>
        <View style={styles.modalHeader}>
          <View style={styles.modalTitleArea}>
            <Text style={styles.modalTitle}>{insight?.title}</Text>
            <Text style={styles.modalSubtitle}>{insight?.subtitle}</Text>
          </View>
          <TouchableOpacity
            style={styles.modalCloseButton}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Fechar detalhes"
          >
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        {insight ? (
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.detailMetricsGrid}>
              <DetailMetric label="Agendamentos" value={String(insight.appointments.length)} />
              <DetailMetric label="Planejado" value={formatCurrency(insight.totals.total)} />
              <DetailMetric label="Sinais" value={formatCurrency(insight.totals.deposit)} />
              <DetailMetric label="Falta pagar" value={formatCurrency(insight.totals.remaining)} />
              <DetailMetric label="Ticket médio" value={formatCurrency(insight.averageTicket)} />
              <DetailMetric label="Sinalizado" value={`${insight.paidPercent}%`} />
            </View>

            <View style={styles.decisionBlock}>
              <Text style={styles.decisionTitle}>Ponto de atenção</Text>
              {insight.topPendingAppointment && getRemainingAmount(insight.topPendingAppointment) > 0 ? (
                <Text style={styles.decisionText}>
                  Maior falta pagar: {formatCurrency(getRemainingAmount(insight.topPendingAppointment))}
                  {' '}de {insight.topPendingAppointment.clientName || 'cliente'}.
                </Text>
              ) : (
                <Text style={styles.decisionText}>Nenhuma falta pagar relevante neste recorte.</Text>
              )}
              {insight.nextAppointment ? (
                <Text style={styles.decisionText}>
                  Próximo atendimento: {formatAppointmentDate(insight.nextAppointment.startAt)}
                  {' '}às {formatAppointmentTime(insight.nextAppointment.startAt)}.
                </Text>
              ) : null}
            </View>

            <Text style={styles.modalSectionTitle}>Agendamentos do recorte</Text>
            {insight.appointments.length > 0 ? (
              <>
                {insight.appointments.slice(0, 8).map((appointment) => (
                  <AppointmentDetailRow key={String(appointment.id)} appointment={appointment} />
                ))}
                {insight.appointments.length > 8 ? (
                  <Text style={styles.moreAppointmentsText}>
                    +{insight.appointments.length - 8} agendamento(s) neste recorte.
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={styles.modalEmptyText}>{insight.emptyText}</Text>
            )}
          </ScrollView>
        ) : null}
      </View>
    </View>
  </Modal>
);

// Seletor de mes (#150): os 12 meses do ano numa grade, com o ano em cima.
// Tocar num mes fecha o seletor e leva a tela inteira para ele. Tocar fora
// tambem fecha, porque e o que a usuaria tenta primeiro.
const MonthPickerModal = ({
  visible,
  pickerYear,
  selectedYear,
  selectedMonthIndex,
  canGoToPreviousYear,
  canGoToNextYear,
  onChangeYear,
  onSelectMonth,
  onClose,
}) => {
  const today = new Date();
  // A ultima linha (Out/Nov/Dez) nao pode ficar na zona da barra de inicio do
  // iPhone, onde o toque disputa com o gesto de sair do app.
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Fechar seletor de mês"
        />
        <View style={[styles.modalContent, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleArea}>
              <Text style={styles.modalTitle}>Escolha o mês</Text>
            </View>
            <TouchableOpacity
              style={styles.modalCloseButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Fechar seletor de mês"
            >
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.pickerYearRow}>
            <TouchableOpacity
              style={[styles.roundButton, !canGoToPreviousYear && styles.roundButtonDisabled]}
              onPress={() => onChangeYear(-1)}
              disabled={!canGoToPreviousYear}
              accessibilityRole="button"
              accessibilityLabel="Ano anterior"
            >
              <Ionicons name="chevron-back" size={22} color={colors.primary} />
            </TouchableOpacity>
            <Text style={styles.pickerYearText}>{pickerYear}</Text>
            <TouchableOpacity
              style={[styles.roundButton, !canGoToNextYear && styles.roundButtonDisabled]}
              onPress={() => onChangeYear(1)}
              disabled={!canGoToNextYear}
              accessibilityRole="button"
              accessibilityLabel="Próximo ano"
            >
              <Ionicons name="chevron-forward" size={22} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.monthGrid}>
            {MONTH_LONG_LABELS.map((label, monthIndex) => {
              const isSelected = pickerYear === selectedYear && monthIndex === selectedMonthIndex;
              const isCurrentMonth = pickerYear === today.getFullYear() && monthIndex === today.getMonth();

              return (
                <View key={label} style={styles.monthCellWrapper}>
                  <TouchableOpacity
                    style={[
                      styles.monthCell,
                      isCurrentMonth && styles.monthCellCurrent,
                      isSelected && styles.monthCellSelected,
                    ]}
                    onPress={() => onSelectMonth(monthIndex)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${label} de ${pickerYear}${isCurrentMonth ? ', mês atual' : ''}`}
                  >
                    <Text style={[styles.monthCellText, isSelected && styles.monthCellTextSelected]}>
                      {capitalize(label)}
                    </Text>
                    {isCurrentMonth ? (
                      <Text style={[styles.monthCellHint, isSelected && styles.monthCellTextSelected]}>
                        mês atual
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const pluralize = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;

// Teto do aumento de letra nos valores do card. Em 320pt (iPhone SE ou zoom de
// tela) com "Texto maior", sem teto o valor nao cabia e saia com reticencias.
const MONEY_MAX_FONT_MULTIPLIER = 1.3;
const MONEY_PAIR_GAP = 8;
const MONEY_CELL_PADDING = 10;
const MONEY_CELL_VALUE_SIZE = 17;
const MONEY_CELL_VALUE_MIN_SIZE = 9;

// Linha so de leitura do card, sem seta, porque nao abre nada. O leitor de
// tela le a linha como um item so, com o nome junto do valor.
//
// Normal: nome e detalhe a esquerda, valor a direita. O texto tem largura
// minima e o valor encolhe se faltar espaco, para "atendimentos" nao partir no
// meio em tela estreita com letra maior.
//
// `stacked` (o "Ate agora", com o valor grande): nome e detalhe em cima e o
// valor embaixo, com a largura toda.
const InfoRow = ({ label, value, detail, stacked = false }) => (
  <View
    style={stacked ? null : styles.metricRow}
    accessible
    accessibilityLabel={`${label}: ${value}. ${detail}`}
  >
    <View style={stacked ? null : [styles.metricTextArea, styles.infoRowTextArea]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricDetail}>{detail}</Text>
    </View>
    <Text
      style={stacked ? styles.progressTotalValue : styles.infoRowValue}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      maxFontSizeMultiplier={MONEY_MAX_FONT_MULTIPLIER}
    >
      {value}
    </Text>
  </View>
);

// Uma caixa do "Ate agora". O leitor de tela fala o nome da linha junto, para
// a caixa nao ficar solta.
const MoneyCell = ({ lineLabel, label, text, fontSize }) => (
  <View style={styles.moneyCell} accessible accessibilityLabel={`${lineLabel}, ${label}: ${text}`}>
    {/* Rotulo numa linha so: se um quebrasse e o outro nao, os valores lado a
        lado ficariam em alturas diferentes. */}
    <Text
      style={styles.moneyCellLabel}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.8}
      maxFontSizeMultiplier={MONEY_MAX_FONT_MULTIPLIER}
    >
      {label}
    </Text>
    {/* O tamanho vem de fora, igual para as duas caixas. O ajuste automatico
        fica so de reserva, se a estimativa errar. */}
    <Text
      style={[styles.moneyCellValue, { fontSize }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.5}
      maxFontSizeMultiplier={MONEY_MAX_FONT_MULTIPLIER}
    >
      {text}
    </Text>
  </View>
);

// Pedido dela (#156): embaixo do total do "Ate agora", de onde ele veio. As
// duas caixas somam o total.
const DepositSplit = ({ lineLabel, deposit, net }) => {
  const { fontScale } = useWindowDimensions();
  const [textWidth, setTextWidth] = useState(0);
  const items = [
    { label: 'Sinais', text: formatCurrency(deposit) },
    { label: 'Fora os sinais', text: formatCurrency(net) },
  ];
  const fontSize = getSharedFontSize(items.map((item) => item.text), textWidth, {
    baseSize: MONEY_CELL_VALUE_SIZE,
    minSize: MONEY_CELL_VALUE_MIN_SIZE,
    fontScale: Math.min(fontScale || 1, MONEY_MAX_FONT_MULTIPLIER),
  });

  const handleLayout = (event) => {
    const width = Math.max((event.nativeEvent.layout.width - MONEY_PAIR_GAP) / 2 - MONEY_CELL_PADDING * 2, 0);
    // So muda com diferenca real, para o onLayout nao ficar redesenhando a toa.
    setTextWidth((current) => (Math.abs(current - width) < 0.5 ? current : width));
  };

  return (
    <View style={styles.moneyPair} onLayout={handleLayout}>
      {items.map((item) => (
        <MoneyCell
          key={item.label}
          lineLabel={lineLabel}
          label={item.label}
          text={item.text}
          fontSize={fontSize}
        />
      ))}
    </View>
  );
};

// "Faturado ate aqui" do mes de hoje (#150): quanto ja entrou e quanto ainda
// falta ate o fim do mes. No "Ate agora", quanto entrou de sinal e fora dele
// (#156). E um complemento, entao fica depois do Dia a dia e pode ser
// desligado em Configuracoes > Recursos opcionais.
const MonthProgressCard = ({ progress, referenceDate, display }) => {
  const monthName = MONTH_LONG_LABELS[referenceDate.getMonth()];
  const lastDayText = formatAppointmentDate(endOfMonth(referenceDate));
  const hasAppointments = progress.doneCount + progress.upcomingCount > 0;
  // Sem sinal no que ja foi feito, as caixas so repetiriam o total com um
  // "Sinais R$ 0,00": fica so o total. Isso cobre o mes sem nenhum sinal.
  const showDepositSplit = display.monthProgressSignals && progress.doneDeposit > 0;
  // Barra com algum valor nunca fica vazia, mesmo abaixo de 1%.
  const fillPercent = progress.done > 0 ? Math.max(progress.percent, 2) : 0;
  const doneText = progress.doneCount > 0
    ? pluralize(progress.doneCount, 'atendimento feito', 'atendimentos feitos')
    : 'Nenhum atendimento feito ainda';
  const upcomingText = progress.upcomingCount > 0
    ? `${pluralize(progress.upcomingCount, 'atendimento agendado', 'atendimentos agendados')} até ${lastDayText}`
    : `Nada mais agendado até ${lastDayText}`;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Faturado até aqui</Text>
      <Text style={styles.sectionSubtitle}>
        {capitalize(monthName)}, até hoje às {formatAppointmentTime(referenceDate)}
      </Text>

      {hasAppointments ? (
        <>
          <InfoRow
            label="Até agora"
            value={formatCurrency(progress.done)}
            detail={doneText}
            stacked
          />
          {showDepositSplit ? (
            <DepositSplit lineLabel="Até agora" deposit={progress.doneDeposit} net={progress.doneNet} />
          ) : null}
          <View
            style={styles.progressTrack}
            accessibilityRole="progressbar"
            accessibilityLabel={`Faturado até aqui: ${progress.percent}% do previsto para ${monthName}`}
            accessibilityValue={{ min: 0, max: 100, now: progress.percent }}
          >
            <View style={[styles.progressFill, { width: `${fillPercent}%` }]} />
          </View>
          <Text style={styles.progressPercent}>{progress.percent}% do previsto para {monthName}</Text>

          {/* Pedido dela (#156): o que falta e o previsto so com o total. */}
          <View style={styles.divider} />
          <InfoRow
            label="Falta no mês"
            value={formatCurrency(progress.upcoming)}
            detail={upcomingText}
          />
          {display.monthProgressNetUpcoming && progress.upcomingDeposit > 0 ? (
            <DepositSplit lineLabel="Falta no mês" deposit={progress.upcomingDeposit} net={progress.upcomingNet} />
          ) : null}
          <View style={styles.divider} />
          <InfoRow
            label="Previsto no mês"
            value={formatCurrency(progress.expected)}
            detail="O que já foi feito + o que falta"
          />
          {display.monthProgressNetUpcoming && progress.upcomingDeposit > 0 ? (
            <DepositSplit lineLabel="Previsto no mês" deposit={progress.doneDeposit + progress.upcomingDeposit} net={progress.expectedNet} />
          ) : null}
          {display.monthProgressNetUpcoming && progress.upcomingDeposit > 0 ? (
            <Text style={styles.noteText}>
              Fora os sinais: tirando o que as clientes já pagaram de sinal.
            </Text>
          ) : null}
        </>
      ) : (
        <Text style={styles.noteText}>Nenhum atendimento agendado em {monthName} ainda.</Text>
      )}
    </View>
  );
};

const getPhaseNote = (phase) => {
  if (phase === 'current') {
    return 'Mês em andamento: já conta o que ainda está agendado.';
  }

  if (phase === 'future') {
    return 'Mês que ainda vai chegar: só o que já está agendado.';
  }

  return null;
};

const FinancaScreen = () => {
  const topPadding = useScreenTopPadding();
  const accountSettings = useAccountSettings();
  const navigation = useNavigation();
  const display = accountSettings.financeDisplay || {};
  currencyValuesHidden = display.hideValues === true;
  const initialYear = new Date().getFullYear();

  // Dia a dia: agendamentos do mes atual e do proximo.
  const [appointments, setAppointments] = useState([]);
  const [referenceDate, setReferenceDate] = useState(new Date());
  const [operationsError, setOperationsError] = useState('');
  // So vira true quando a lista chegou: antes disso o "Faturado ate aqui" nao
  // tem o que mostrar e um R$ 0,00 seria falso.
  const [operationsLoaded, setOperationsLoaded] = useState(false);
  const [selectedInsightKey, setSelectedInsightKey] = useState(null);

  // Comparativo: resumo mensal do ano escolhido e do anterior (lBorD/api#76).
  const [year, setYear] = useState(initialYear);
  const [selectedMonthIndex, setSelectedMonthIndex] = useState(() => getDefaultMonthIndex(initialYear));
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  // Ano mostrado dentro do seletor: so vale para a tela quando ela escolhe o mes.
  const [pickerYear, setPickerYear] = useState(initialYear);
  const [metricKey, setMetricKey] = useState('revenue');
  const [summary, setSummary] = useState({ year: null, months: [], registeredClients: 0 });
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const yearRef = useRef(initialYear);
  // Trocar de ano rapido dispara varias leituras; so a ultima vale.
  const summaryRequestRef = useRef(0);

  const loadSummary = useCallback(async (targetYear) => {
    const requestId = summaryRequestRef.current + 1;
    summaryRequestRef.current = requestId;
    setSummaryLoading(true);
    setSummaryError('');

    try {
      const data = await fetchMonthlySummary(getSummaryRange(targetYear));

      if (summaryRequestRef.current === requestId) {
        setSummary({
          year: targetYear,
          months: Array.isArray(data?.months) ? data.months : [],
          registeredClients: Number(data?.totals?.registeredClients || 0),
        });
      }
    } catch (error) {
      if (summaryRequestRef.current === requestId) {
        console.error('Erro ao carregar comparativo do financeiro:', error.response?.data || error.message);

        if (!isSessionExpiredError(error)) {
          setSummaryError('Não foi possível carregar o comparativo.');
        }
      }
    } finally {
      if (summaryRequestRef.current === requestId) {
        setSummaryLoading(false);
      }
    }
  }, []);

  const loadOperations = useCallback(async () => {
    setOperationsError('');

    try {
      const today = new Date();
      const from = startOfMonth(today).toISOString();
      const to = endOfMonth(addMonths(today, 1)).toISOString();
      const data = await listAppointments({ from, to });

      setReferenceDate(today);
      setAppointments(Array.isArray(data) ? data : []);
      setOperationsLoaded(true);
    } catch (error) {
      console.error('Erro ao carregar financeiro:', error.response?.data || error.message);

      if (!isSessionExpiredError(error)) {
        setOperationsError('Não foi possível carregar o dia a dia.');
      }
    }
  }, []);

  const loadAll = useCallback(async ({ isRefresh = false } = {}) => {
    if (!isRefresh && !hasLoadedRef.current) {
      setLoading(true);
    }

    await Promise.all([loadOperations(), loadSummary(yearRef.current)]);

    hasLoadedRef.current = true;
    setLoading(false);
    setRefreshing(false);
  }, [loadOperations, loadSummary]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadAll({ isRefresh: true });
  }, [loadAll]);

  const maxYear = new Date().getFullYear() + 1;

  const isYearAllowed = (targetYear) => targetYear >= MIN_YEAR && targetYear <= maxYear;

  // Unico caminho para trocar o mes em foco: se o ano mudar, busca o resumo dele.
  const goToMonth = (targetYear, targetMonthIndex) => {
    if (!isYearAllowed(targetYear)) {
      return;
    }

    setSelectedMonthIndex(targetMonthIndex);

    if (targetYear !== year) {
      yearRef.current = targetYear;
      setYear(targetYear);
      loadSummary(targetYear);
    }
  };

  // Setas do topo: um mes por toque, e o ano vira junto em janeiro/dezembro.
  const previousMonthTarget = stepMonth({ year, monthIndex: selectedMonthIndex }, -1);
  const nextMonthTarget = stepMonth({ year, monthIndex: selectedMonthIndex }, 1);
  const canGoToPreviousMonth = isYearAllowed(previousMonthTarget.year);
  const canGoToNextMonth = isYearAllowed(nextMonthTarget.year);

  const openMonthPicker = () => {
    setPickerYear(year);
    setMonthPickerOpen(true);
  };

  const changePickerYear = (delta) => {
    if (isYearAllowed(pickerYear + delta)) {
      setPickerYear(pickerYear + delta);
    }
  };

  const selectMonthFromPicker = (monthIndex) => {
    setMonthPickerOpen(false);
    goToMonth(pickerYear, monthIndex);
  };

  const entries = useMemo(() => buildYearComparison(
    summary.year === year ? summary.months : [],
    year,
    new Date(),
  ), [summary, year]);

  const selectedEntry = entries[selectedMonthIndex];
  const previousYear = year - 1;
  const chartMetrics = display.clientData ? CHART_METRICS : CHART_METRICS.filter((metric) => metric.key !== 'clientsServed');
  const chartMetric = chartMetrics.find((metric) => metric.key === metricKey) || chartMetrics[0];
  const formatChartValue = chartMetric.isCurrency ? formatCurrency : formatCount;
  const hasSummary = summary.year === year;
  const hasPreviousYearData = hasSummary && hasAnyMovement(entries, 'previous');
  const yearToDateLastIndex = getYearToDateLastMonthIndex(year, new Date());
  const yearToDateCurrent = sumPeriod(entries, 'current', yearToDateLastIndex);
  const yearToDatePrevious = sumPeriod(entries, 'previous', yearToDateLastIndex);
  const thisYear = new Date().getFullYear();
  const isCurrentYear = year === thisYear;
  // No ano atual o acumulado vai ate o mes de hoje, mesmo em dezembro.
  const yearToDateLabel = isCurrentYear
    ? `De janeiro a ${MONTH_LONG_LABELS[yearToDateLastIndex]}`
    : `Ano inteiro${year > thisYear ? ' (previsto)' : ''}`;
  const yearToDateShortLabel = `jan a ${MONTH_SHORT_LABELS[yearToDateLastIndex]}`;
  const selectedMonthName = MONTH_LONG_LABELS[selectedMonthIndex];
  const { current: selectedCurrent, previous: selectedPrevious } = selectedEntry;
  const phaseNote = getPhaseNote(selectedEntry.phase);

  const {
    todayTotals,
    currentMonthTotals,
    nextMonthTotals,
    todayAppointments,
    currentMonthAppointments,
    nextMonthAppointments,
    currentMonthLabel,
    nextMonthLabel,
  } = useMemo(() => {
    const validItems = appointments.filter(isValidFinanceAppointment);
    const todayStart = startOfDay(referenceDate);
    const todayEnd = endOfDay(referenceDate);
    const currentMonthStart = startOfMonth(referenceDate);
    const currentMonthEnd = endOfMonth(referenceDate);
    const nextMonthDate = addMonths(referenceDate, 1);
    const nextMonthStart = startOfMonth(nextMonthDate);
    const nextMonthEnd = endOfMonth(nextMonthDate);

    const todayItems = validItems.filter((appointment) => isInRange(appointment, todayStart, todayEnd));
    const currentMonthItems = validItems.filter((appointment) => (
      isInRange(appointment, currentMonthStart, currentMonthEnd)
    ));
    const nextMonthItems = validItems.filter((appointment) => (
      isInRange(appointment, nextMonthStart, nextMonthEnd)
    ));

    return {
      todayTotals: sumFinancials(todayItems),
      currentMonthTotals: sumFinancials(currentMonthItems),
      nextMonthTotals: sumFinancials(nextMonthItems),
      todayAppointments: todayItems,
      currentMonthAppointments: currentMonthItems,
      nextMonthAppointments: nextMonthItems,
      currentMonthLabel: formatMonthLabel(referenceDate),
      nextMonthLabel: formatMonthLabel(nextMonthDate),
    };
  }, [appointments, referenceDate]);

  // "Agora" e a hora em que o dia a dia carregou: volta a contar a cada vez que
  // a tela abre ou e puxada para atualizar.
  const monthProgress = useMemo(() => buildMonthProgress(
    currentMonthAppointments,
    referenceDate,
    getAppointmentTotalValue,
    (appointment) => getPositiveCurrencyValue(appointment.depositAmount),
  ), [currentMonthAppointments, referenceDate]);

  const insights = useMemo(() => ({
    today: buildInsight({
      title: 'Hoje',
      subtitle: 'Faturamento e pendências do dia',
      totals: todayTotals,
      appointments: todayAppointments,
      emptyText: 'Nenhum agendamento válido hoje.',
    }),
    currentMonth: buildInsight({
      title: 'Este mês',
      subtitle: currentMonthLabel,
      totals: currentMonthTotals,
      appointments: currentMonthAppointments,
      emptyText: 'Nenhum agendamento válido neste mês.',
    }),
    nextMonth: buildInsight({
      title: 'Próximo mês',
      subtitle: nextMonthLabel,
      totals: nextMonthTotals,
      appointments: nextMonthAppointments,
      emptyText: 'Nenhum agendamento válido no próximo mês.',
    }),
  }), [
    currentMonthAppointments,
    currentMonthLabel,
    currentMonthTotals,
    nextMonthAppointments,
    nextMonthLabel,
    nextMonthTotals,
    todayAppointments,
    todayTotals,
  ]);

  const selectedInsight = selectedInsightKey ? insights[selectedInsightKey] : null;

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Carregando financeiro...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.contentContainer, { paddingTop: topPadding }]}
      refreshControl={(
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={[colors.primary]}
        />
      )}
    >
      <Text style={styles.title}>Financeiro</Text>
      <TouchableOpacity
        style={styles.hideValuesButton}
        onPress={() => changeAccountSettings({ financeDisplay: { hideValues: !display.hideValues } }).catch((error) => {
          if (!isSessionExpiredError(error)) Alert.alert('Erro', 'Não foi possível salvar agora. Tente novamente.');
        })}
        accessibilityRole="button"
        accessibilityLabel={display.hideValues ? 'Mostrar valores' : 'Ocultar valores'}
      >
        <Ionicons name={display.hideValues ? 'eye-outline' : 'eye-off-outline'} size={18} color={colors.primary} />
        <Text style={styles.hideValuesText}>{display.hideValues ? 'Mostrar valores' : 'Ocultar valores'}</Text>
      </TouchableOpacity>

      {/* Um lugar so para escolher o periodo (#150): setas para andar mes a mes
          e o nome do mes abre a lista. Fica fora do card para nao sumir
          enquanto o ano novo carrega. */}
      <View style={styles.periodBar}>
        <TouchableOpacity
          style={[styles.roundButton, !canGoToPreviousMonth && styles.roundButtonDisabled]}
          onPress={() => goToMonth(previousMonthTarget.year, previousMonthTarget.monthIndex)}
          disabled={!canGoToPreviousMonth}
          accessibilityRole="button"
          accessibilityLabel="Mês anterior"
        >
          <Ionicons name="chevron-back" size={22} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.periodButton}
          onPress={openMonthPicker}
          accessibilityRole="button"
          accessibilityLabel={`${capitalize(selectedMonthName)} de ${year}. Toque para escolher outro mês`}
        >
          <Ionicons name="calendar-outline" size={18} color={colors.primary} />
          <Text style={styles.periodText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {capitalize(selectedMonthName)} de {year}
          </Text>
          <Ionicons name="chevron-down" size={16} color={colors.darkGray} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.roundButton, !canGoToNextMonth && styles.roundButtonDisabled]}
          onPress={() => goToMonth(nextMonthTarget.year, nextMonthTarget.monthIndex)}
          disabled={!canGoToNextMonth}
          accessibilityRole="button"
          accessibilityLabel="Próximo mês"
        >
          <Ionicons name="chevron-forward" size={22} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {summaryError ? (
        <View style={styles.errorCard}>
          <View style={styles.errorIcon}>
            <Ionicons name="alert-circle-outline" size={20} color={colors.error} />
          </View>
          <View style={styles.errorTextArea}>
            <Text style={styles.errorTitle}>Erro ao carregar</Text>
            <Text style={styles.errorText}>{summaryError}</Text>
          </View>
          <TouchableOpacity style={styles.retryButton} onPress={() => loadSummary(year)}>
            <Text style={styles.retryButtonText}>Tentar</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {hasSummary ? (
        <>
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleArea}>
                <Text style={styles.sectionTitle}>Resumo de {selectedMonthName}</Text>
                {display.comparePreviousYear ? <Text style={styles.sectionSubtitle}>comparado com {selectedMonthName} de {previousYear}</Text> : null}
              </View>
              {summaryLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>

            <View style={styles.comparisonGrid}>
              <ComparisonCell
                label="Faturamento"
                value={formatCurrency(selectedCurrent.revenue)}
                previousText={display.comparePreviousYear ? `${previousYear}: ${formatCurrency(selectedPrevious.revenue)}` : ''}
                variation={display.comparePreviousYear ? calculateVariation(selectedCurrent.revenue, selectedPrevious.revenue) : { kind: 'none' }}
              />
              <ComparisonCell
                label="Atendimentos"
                value={formatCount(selectedCurrent.appointments)}
                previousText={display.comparePreviousYear ? `${previousYear}: ${formatCount(selectedPrevious.appointments)}` : ''}
                variation={display.comparePreviousYear ? calculateVariation(selectedCurrent.appointments, selectedPrevious.appointments) : { kind: 'none' }}
              />
              <ComparisonCell
                label="Ticket médio"
                value={formatAverage(selectedCurrent.averageTicket, selectedCurrent.appointments)}
                previousText={display.comparePreviousYear ? `${previousYear}: ${formatAverage(selectedPrevious.averageTicket, selectedPrevious.appointments)}` : ''}
                variation={display.comparePreviousYear ? calculateAverageVariation(
                  selectedCurrent.averageTicket,
                  selectedCurrent.appointments,
                  selectedPrevious.averageTicket,
                  selectedPrevious.appointments,
                ) : { kind: 'none' }}
              />
              {display.clientData ? <ComparisonCell
                label="Clientes atendidas"
                value={formatCount(selectedCurrent.clientsServed)}
                previousText={`${previousYear}: ${formatCount(selectedPrevious.clientsServed)}`}
                variation={calculateVariation(selectedCurrent.clientsServed, selectedPrevious.clientsServed)}
              /> : null}
              {display.summaryNet ? <View style={styles.summaryNet}>
                <Text style={styles.summaryNetTitle}>Sinais e fora os sinais</Text>
                <Text style={styles.summaryNetText}>Sinais: {formatCurrency(selectedCurrent.deposits)}</Text>
                <Text style={styles.summaryNetText}>Fora os sinais: {formatCurrency(Math.max(selectedCurrent.revenue - selectedCurrent.deposits, 0))}</Text>
              </View> : null}
            </View>

            {selectedCurrent.canceled > 0 ? (
              <Text style={styles.noteText}>
                {selectedCurrent.canceled === 1
                  ? '1 cancelamento no mês (fora do faturamento).'
                  : `${selectedCurrent.canceled} cancelamentos no mês (fora do faturamento).`}
              </Text>
            ) : null}
            {phaseNote ? <Text style={styles.noteText}>{phaseNote}</Text> : null}

            {/* Auxiliares (#122): o repasse nao e dinheiro da dona. So aparece
                no mes que teve auxiliar; sem isso o card fica como antes. */}
            {selectedCurrent.payouts > 0 ? (
              <View style={styles.payoutBox}>
                <View style={styles.payoutLine}>
                  <Text style={styles.payoutLabel}>Repasses às auxiliares</Text>
                  <Text style={styles.payoutValue}>{formatCurrency(selectedCurrent.payouts)}</Text>
                </View>
                <View style={styles.payoutLine}>
                  <Text style={[styles.payoutLabel, styles.payoutStrong]}>Fica com você</Text>
                  <Text style={[styles.payoutValue, styles.payoutStrong]}>
                    {formatCurrency(selectedCurrent.ownerRevenue)}
                  </Text>
                </View>
                <Text style={styles.payoutListTitle}>Cada auxiliar tem a receber</Text>
                {selectedCurrent.payoutsByProfessional.map((item) => (
                  <View key={item.professionalId} style={styles.payoutLine}>
                    <Text style={styles.payoutLabel}>
                      {item.name || 'Auxiliar'} · {item.services} {item.services === 1 ? 'procedimento' : 'procedimentos'}
                    </Text>
                    <Text style={styles.payoutValue}>{formatCurrency(item.amount)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {display.monthlyChart ? <View style={styles.section}>
            <Text style={styles.sectionTitle}>Mês a mês</Text>
            <View style={styles.metricToggle} accessibilityRole="radiogroup">
              {chartMetrics.map((metric) => {
                const isActive = metric.key === metricKey;

                return (
                  <TouchableOpacity
                    key={metric.key}
                    style={[styles.metricToggleOption, isActive && styles.metricToggleOptionActive]}
                    onPress={() => setMetricKey(metric.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isActive }}
                  >
                    <Text style={[styles.metricToggleText, isActive && styles.metricToggleTextActive]}>
                      {metric.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <MonthlyBarChart
              entries={entries}
              metric={chartMetric}
              year={year}
              selectedMonthIndex={selectedMonthIndex}
              onSelectMonth={setSelectedMonthIndex}
              formatValue={formatChartValue}
            />

            <Text style={styles.noteText}>Toque num mês para ver a comparação lá em cima.</Text>
            {!hasPreviousYearData ? (
              <Text style={styles.noteText}>Ainda não há atendimentos em {previousYear} para comparar.</Text>
            ) : null}
          </View> : null}

          {display.yearAccumulated ? <View style={styles.section}>
            <Text style={styles.sectionTitle}>Acumulado do ano</Text>
            <Text style={styles.sectionSubtitle}>
              {yearToDateLabel}: {year} x {previousYear}
            </Text>
            <View style={styles.periodList}>
              <PeriodRow
                label="Faturamento"
                value={formatCurrency(yearToDateCurrent.revenue)}
                previousText={`${previousYear}: ${formatCurrency(yearToDatePrevious.revenue)}`}
                variation={calculateVariation(yearToDateCurrent.revenue, yearToDatePrevious.revenue)}
              />
              <View style={styles.divider} />
              <PeriodRow
                label="Atendimentos"
                value={formatCount(yearToDateCurrent.appointments)}
                previousText={`${previousYear}: ${formatCount(yearToDatePrevious.appointments)}`}
                variation={calculateVariation(yearToDateCurrent.appointments, yearToDatePrevious.appointments)}
              />
              <View style={styles.divider} />
              <PeriodRow
                label="Ticket médio"
                value={formatAverage(yearToDateCurrent.averageTicket, yearToDateCurrent.appointments)}
                previousText={`${previousYear}: ${formatAverage(yearToDatePrevious.averageTicket, yearToDatePrevious.appointments)}`}
                variation={calculateAverageVariation(
                  yearToDateCurrent.averageTicket,
                  yearToDateCurrent.appointments,
                  yearToDatePrevious.averageTicket,
                  yearToDatePrevious.appointments,
                )}
              />
            </View>
            {isCurrentYear ? (
              <Text style={styles.noteText}>
                O mês atual ainda está em andamento: conta o que já está agendado.
              </Text>
            ) : null}
          </View> : null}

          {display.clientData ? <View style={styles.section}>
            <Text style={styles.sectionTitle}>Clientes</Text>
            <View style={styles.clientsGrid}>
              <View style={styles.clientsCell}>
                <Text style={styles.clientsValue}>{formatCount(summary.registeredClients)}</Text>
                <Text style={styles.clientsLabel}>cadastradas</Text>
              </View>
              <View style={styles.clientsCell}>
                <Text style={styles.clientsValue}>{formatCount(selectedCurrent.newClients)}</Text>
                <Text style={styles.clientsLabel}>novas em {MONTH_SHORT_LABELS[selectedMonthIndex]}</Text>
              </View>
              <View style={styles.clientsCell}>
                <Text style={styles.clientsValue}>{formatCount(selectedCurrent.clientsServed)}</Text>
                <Text style={styles.clientsLabel}>atendidas em {MONTH_SHORT_LABELS[selectedMonthIndex]}</Text>
              </View>
            </View>
            <PeriodRow
              label={`Novas no ano (${yearToDateShortLabel})`}
              value={formatCount(yearToDateCurrent.newClients)}
              previousText={`${previousYear}: ${formatCount(yearToDatePrevious.newClients)}`}
              variation={calculateVariation(yearToDateCurrent.newClients, yearToDatePrevious.newClients)}
            />
            <Text style={styles.noteText}>Nova = primeiro atendimento com você naquele mês.</Text>
          </View> : null}
        </>
      ) : (
        <View style={[styles.section, styles.placeholderSection]}>
          {summaryLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
          <Text style={styles.placeholderText}>
            {summaryLoading
              ? `Carregando ${year}...`
              : 'O comparativo não carregou. Toque em "Tentar" no aviso acima.'}
          </Text>
        </View>
      )}

      {display.dayByDay ? <View style={styles.section}>
        <Text style={styles.sectionTitle}>Dia a dia</Text>
        {operationsError ? (
          <View style={styles.inlineError}>
            <Text style={styles.inlineErrorText}>{operationsError}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => loadOperations()}>
              <Text style={styles.retryButtonText}>Tentar</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <MetricRow
          label="Hoje"
          value={formatCurrency(todayTotals.total)}
          detail={`${todayAppointments.length} agendamento(s)`}
          onPress={() => setSelectedInsightKey('today')}
        />
        <View style={styles.divider} />
        <MetricRow
          label="Este mês"
          value={formatCurrency(currentMonthTotals.total)}
          detail={`${currentMonthAppointments.length} agendamento(s) · ${currentMonthLabel}`}
          onPress={() => setSelectedInsightKey('currentMonth')}
        />
        <View style={styles.divider} />
        <MetricRow
          label="Próximo mês"
          value={formatCurrency(nextMonthTotals.total)}
          detail={`${nextMonthAppointments.length} agendamento(s) · ${nextMonthLabel}`}
          onPress={() => setSelectedInsightKey('nextMonth')}
        />
      </View> : null}

      {/* Sem os agendamentos do mes nao ha o que mostrar: o erro e o "Tentar"
          ficam so no Dia a dia, logo acima. Enquanto o "Tentar" carrega depois
          de uma falha, o card continua escondido. */}
      {accountSettings.monthProgressEnabled && operationsLoaded && !operationsError ? (
        <MonthProgressCard progress={monthProgress} referenceDate={referenceDate} display={display} />
      ) : null}

      <TouchableOpacity style={styles.settingsShortcut} onPress={() => navigation.navigate('Configurações')} accessibilityRole="button" accessibilityLabel="Escolher o que aparece aqui">
        <Ionicons name="options-outline" size={18} color={colors.primary} />
        <Text style={styles.settingsShortcutText}>Escolher o que aparece aqui</Text>
      </TouchableOpacity>

      <InsightModal
        insight={selectedInsight}
        onClose={() => setSelectedInsightKey(null)}
      />

      <MonthPickerModal
        visible={monthPickerOpen}
        pickerYear={pickerYear}
        selectedYear={year}
        selectedMonthIndex={selectedMonthIndex}
        canGoToPreviousYear={isYearAllowed(pickerYear - 1)}
        canGoToNextYear={isYearAllowed(pickerYear + 1)}
        onChangeYear={changePickerYear}
        onSelectMonth={selectMonthFromPicker}
        onClose={() => setMonthPickerOpen(false)}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  hideValuesButton: {
    minHeight: 44,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
  },
  hideValuesText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  settingsShortcut: {
    minHeight: 44,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    marginVertical: 12,
  },
  settingsShortcutText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  summaryNet: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  summaryNetTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  summaryNetText: { color: colors.darkGray, fontSize: 13, marginTop: 4 },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentContainer: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    paddingHorizontal: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 15,
    color: colors.darkGray,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.text,
    marginBottom: 12,
  },
  periodBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 6,
    marginBottom: 12,
  },
  // Alvo de toque de 44pt: botao que a usuaria acerta sem mirar.
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(165, 133, 102, 0.12)',
  },
  roundButtonDisabled: {
    opacity: 0.35,
  },
  periodButton: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  periodText: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  pickerYearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    marginBottom: 14,
  },
  pickerYearText: {
    minWidth: 64,
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  monthCellWrapper: {
    width: '33.333%',
    padding: 4,
  },
  monthCell: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.white,
  },
  monthCellCurrent: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  monthCellSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  monthCellText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  monthCellHint: {
    marginTop: 2,
    fontSize: 11,
    color: colors.darkGray,
  },
  monthCellTextSelected: {
    color: colors.white,
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    gap: 10,
  },
  errorIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 0, 0, 0.08)',
  },
  errorTextArea: {
    flex: 1,
  },
  errorTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  errorText: {
    marginTop: 2,
    fontSize: 12,
    color: colors.darkGray,
  },
  inlineErrorText: {
    flex: 1,
    fontSize: 12,
    color: colors.darkGray,
  },
  inlineError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  retryButton: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  retryButtonText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  section: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitleArea: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: colors.darkGray,
    marginBottom: 10,
  },
  comparisonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  comparisonCell: {
    width: '50%',
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  comparisonLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.darkGray,
    textTransform: 'uppercase',
  },
  comparisonValue: {
    marginTop: 4,
    fontSize: 19,
    fontWeight: '800',
    color: colors.text,
  },
  comparisonFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 3,
    marginTop: 4,
  },
  comparisonPrevious: {
    fontSize: 11,
    color: colors.darkGray,
  },
  variationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  variationText: {
    fontSize: 11,
    fontWeight: '800',
  },
  payoutBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(165, 133, 102, 0.1)',
    gap: 6,
  },
  payoutLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  payoutLabel: {
    flexShrink: 1,
    fontSize: 13,
    color: colors.text,
  },
  payoutValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  payoutStrong: {
    fontSize: 15,
    fontWeight: '800',
  },
  payoutListTitle: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '700',
    color: colors.darkGray,
  },
  noteText: {
    marginTop: 8,
    fontSize: 12,
    lineHeight: 16,
    color: colors.darkGray,
  },
  // gap e padding entram na conta do tamanho de letra (DepositSplit).
  moneyPair: {
    flexDirection: 'row',
    gap: MONEY_PAIR_GAP,
    marginTop: 8,
  },
  moneyCell: {
    flex: 1,
    borderRadius: 10,
    backgroundColor: 'rgba(165, 133, 102, 0.1)',
    paddingHorizontal: MONEY_CELL_PADDING,
    paddingVertical: 8,
  },
  // Texto escuro: o cinza sobre o fundo bege fica com pouco contraste.
  moneyCellLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  moneyCellValue: {
    marginTop: 2,
    fontSize: MONEY_CELL_VALUE_SIZE,
    fontWeight: '800',
    color: colors.text,
  },
  progressTotalValue: {
    marginTop: 4,
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
  },
  // Texto da linha com largura minima: sem ela, o valor grande espremia o nome
  // e partia "atendimentos" no meio em tela estreita com letra maior.
  infoRowTextArea: {
    minWidth: 110,
  },
  // Escuro, e nao o bege do metricValue: o bege sobre branco fica com pouco
  // contraste para 16pt.
  infoRowValue: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'right',
  },
  progressTrack: {
    height: 12,
    marginTop: 14,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: 'rgba(165, 133, 102, 0.18)',
  },
  progressFill: {
    height: '100%',
    borderRadius: 6,
    backgroundColor: colors.primary,
  },
  progressPercent: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  metricToggle: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 3,
    marginTop: 6,
    marginBottom: 12,
  },
  metricToggleOption: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 8,
  },
  metricToggleOptionActive: {
    backgroundColor: colors.primary,
  },
  metricToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  metricToggleTextActive: {
    color: colors.white,
  },
  periodList: {
    marginTop: 2,
  },
  periodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  periodLabel: {
    flex: 1,
    minWidth: 96,
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  periodValues: {
    flexShrink: 1,
    alignItems: 'flex-end',
  },
  periodFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 3,
    marginTop: 2,
  },
  placeholderSection: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 24,
  },
  placeholderText: {
    fontSize: 13,
    color: colors.darkGray,
    textAlign: 'center',
  },
  periodCurrent: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primary,
  },
  periodPrevious: {
    fontSize: 11,
    color: colors.darkGray,
  },
  clientsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
    marginBottom: 12,
  },
  clientsCell: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  clientsValue: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  clientsLabel: {
    marginTop: 2,
    fontSize: 11,
    color: colors.darkGray,
    textAlign: 'center',
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  metricTextArea: {
    flex: 1,
  },
  metricValueArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metricLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  metricDetail: {
    marginTop: 3,
    fontSize: 12,
    color: colors.darkGray,
  },
  metricValue: {
    flexShrink: 0,
    fontSize: 16,
    fontWeight: '800',
    color: colors.primary,
    textAlign: 'right',
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 12,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  modalContent: {
    maxHeight: '88%',
    backgroundColor: colors.white,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
  },
  modalTitleArea: {
    flex: 1,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  modalSubtitle: {
    marginTop: 3,
    fontSize: 13,
    color: colors.darkGray,
    textTransform: 'capitalize',
  },
  modalCloseButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  detailMetricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 12,
  },
  detailMetric: {
    width: '50%',
    padding: 12,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
  },
  detailMetricLabel: {
    fontSize: 12,
    color: colors.darkGray,
    marginBottom: 4,
  },
  detailMetricValue: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  decisionBlock: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  decisionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 6,
  },
  decisionText: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.darkGray,
    marginTop: 3,
  },
  modalSectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 8,
  },
  modalEmptyText: {
    fontSize: 13,
    color: colors.darkGray,
    paddingVertical: 12,
  },
  moreAppointmentsText: {
    fontSize: 12,
    color: colors.darkGray,
    paddingTop: 8,
    paddingBottom: 4,
  },
  appointmentRow: {
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  appointmentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  appointmentClient: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
  appointmentDate: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  appointmentService: {
    marginTop: 3,
    fontSize: 13,
    color: colors.darkGray,
  },
  appointmentFinanceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  appointmentFinanceText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  appointmentStatus: {
    alignSelf: 'flex-start',
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    fontSize: 11,
    fontWeight: '700',
    color: colors.darkGray,
  },
});

export default FinancaScreen;
