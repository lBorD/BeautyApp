import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  BackHandler,
  Keyboard,
  LayoutAnimation,
  Platform,
  RefreshControl,
  ScrollView,
  SectionList,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePickerModal from '../../components/DateTimePickerModal';
import GoogleSyncBadge from './GoogleSyncBadge';
import colors from '../../constants/colors';
import useCurrencyInput from '../../hooks/useCurrencyInput';
import useScreenTopPadding from '../../hooks/useScreenTopPadding';
import useSessionUser from '../../hooks/useSessionUser';
import { isStaffUser } from '../../services/authStorage';
import { listProfessionals } from '../../services/private/professionalAPI';
import {
  calculateDepositAmount,
  calculateRemainingAmount,
  formatCurrency,
  inferDepositPercent,
  isSameCurrencyAmount,
  roundCurrency,
} from '../../utils/currency';
import {
  buildServiceSnapshotMap,
  calculateDiscountAmount,
  calculateDiscountedTotal,
  formatDiscountLabel,
  getAppointmentTotal,
  getDiscountError,
  getInitialDiscount,
  hasCatalogPriceUpdate,
  resolveAppointmentServices,
} from './appointmentPricing';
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
} from './serviceSelection';
import PayoutInput from './PayoutInput';
import DiscountEditor from './DiscountEditor';
import {
  calculateEndAt,
  getEffectiveDuration,
  getInitialCustomDuration,
  normalizeCustomDuration,
} from './appointmentDuration';
import DurationEditor from './DurationEditor';
import { canAdjustDuration, canApplyDiscount, canMarkHomeService } from './optionalFeatures';
import useAccountSettings from '../../hooks/useAccountSettings';
import {
  AGENDA_MAX_LOOKAHEAD_DAYS,
  AGENDA_WINDOW_DAYS,
  addLocalDays,
  buildAgendaSections,
  buildAgendaWindow,
  buildCalendarGridUtcRange,
  endOfLocalDay,
  getLocalDateKey,
  getMonthKey,
  getNextAgendaWindowBlock,
  isCanceledAppointment,
  isDayPlaceholder,
  isWithinWindow,
  mergeAppointmentsById,
  selectAgendaSections,
  sortAppointments,
  startOfLocalDay,
  summarizeAgendaSections,
} from './agendaWindow';
import { getAppointmentActions } from './appointmentActions';
import { getAppointmentAuthorLines } from './appointmentAuthors';
import { getConfirmationEntrySectionKey, isConfirmedAppointment } from './whatsappConfirmation';
import api from '../../services/api';
import { refreshAccountSettings } from '../../services/accountSettings';
import { subscribeAppointmentUpdates } from '../../services/appointmentEvents';
import { isSessionExpiredError } from '../../services/sessionManager';
import {
  archiveAppointment,
  createAppointment,
  listAppointments,
  updateAppointment,
  updateAppointmentStatus,
} from '../../services/private/appointmentAPI';

const DAY_START_HOUR = 8;
const CLIENT_SEARCH_LIMIT = 30;
const DEFAULT_DEPOSIT_PERCENT = 0;
const DEPOSIT_PERCENT_OPTIONS = [0, 15, 30];
// A lista fica curta de proposito: hoje mais o proximo dia com atendimento.
// A setinha do rodape revela os demais, de dois em dois.
const AGENDA_VISIBLE_SECTIONS = 2;
const AGENDA_SECTIONS_STEP = 2;
const ACTION_ANIMATION_DURATION = 180;
const ACTION_POPOVER_MAX_WIDTH = 268;
const ACTION_POPOVER_ESTIMATED_HEIGHT = 250;
const ACTION_POPOVER_SCREEN_MARGIN = 16;
// Folga entre os botoes do formulario e o teclado no Android (#149).
const ANDROID_KEYBOARD_GAP = 12;

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const statusLabels = {
  scheduled: 'Agendado',
  canceled: 'Cancelado',
  completed: 'Concluído',
};

const statusColors = {
  scheduled: '#1677ff',
  canceled: colors.error,
  completed: colors.success,
};

const ACTION_TONE_COLORS = {
  primary: colors.primary,
  success: colors.success,
  destructive: colors.error,
};

// No card o badge do Google fica compacto; aqui cabe a frase inteira.
const googleSyncDetailLabels = {
  pending: 'Aguardando sincronizar com o Google Agenda',
  synced: 'Sincronizado com o Google Agenda',
  failed: 'Não foi possível sincronizar com o Google Agenda',
};

const getAppointmentServices = (appointment) => {
  if (Array.isArray(appointment.services) && appointment.services.length > 0) {
    return appointment.services;
  }

  if (!appointment.serviceId) {
    return [];
  }

  const durationMinutes = appointment.startAt && appointment.endAt
    ? Math.max(
      0,
      Math.round((new Date(appointment.endAt).getTime() - new Date(appointment.startAt).getTime()) / 60000),
    )
    : 0;

  return [{
    id: appointment.serviceId,
    serviceId: appointment.serviceId,
    name: appointment.serviceName,
    serviceName: appointment.serviceName,
    price: appointment.price,
    estimatedTime: durationMinutes,
  }];
};

const getAppointmentServiceIds = (appointment) => {
  if (Array.isArray(appointment.serviceIds) && appointment.serviceIds.length > 0) {
    return appointment.serviceIds;
  }

  return getAppointmentServices(appointment)
    .map((service) => service.serviceId || service.id)
    .filter(Boolean);
};

const getAppointmentServiceName = (appointment) => {
  if (appointment.serviceName) {
    return appointment.serviceName;
  }

  return formatServiceNames(getAppointmentServices(appointment)
    .map((service) => service.serviceName || service.name));
};

const calculateServicesTotal = (services) => services.reduce((totals, service) => ({
  price: totals.price + Number(service.price || 0),
  estimatedTime: totals.estimatedTime + Number(service.estimatedTime || 0),
}), { price: 0, estimatedTime: 0 });

const formatDateLabel = (date) => date.toLocaleDateString('pt-BR', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
});

// "quinta-feira, 13 de agosto" fica longo demais no cabecalho da secao.
const formatSectionDate = (date) => formatDateLabel(date).replace('-feira', '');

const formatShortDate = (date) => date.toLocaleDateString('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const formatTime = (value) => new Date(value).toLocaleTimeString('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
});

const getAppointmentErrorMessage = (error, fallback) => (
  error?.response?.data?.error
  || error?.response?.data?.message
  || fallback
);

const isAppointmentConflictError = (error) => error?.response?.status === 409;

const hasTimeOverlap = (startA, endA, startB, endB) => startA < endB && endA > startB;

const AgendaScreen = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const bottomInset = Math.max(insets.bottom, 8);
  const topPadding = useScreenTopPadding();
  const sessionUser = useSessionUser();
  // Repasse da auxiliar e assunto da dona (decisao de 2026-12-25), como o
  // Financeiro: a funcionaria escolhe quem faz, mas nao ve nem digita o valor.
  // A API tambem nao manda o valor para ela e decide o repasse sozinha.
  const canSeePayouts = !isStaffUser(sessionUser);
  const screenRef = useRef(null);
  const actionButtonRefs = useRef({});
  const formScrollRef = useRef(null);
  const notesFocusedRef = useRef(false);

  // Observacoes e o ultimo campo do formulario (#149). Enquanto ela digita ali,
  // o formulario fica rolado ate o fim: o campo e os botoes ficam logo acima do
  // teclado, inclusive quando o texto ganha linha nova. O ajuste nativo do iOS
  // so mira o cursor quando o teclado abre, e a segunda linha ja caia atras dele.
  const keepNotesVisible = useCallback(() => {
    if (notesFocusedRef.current) {
      formScrollRef.current?.scrollToEnd({ animated: true });
    }
  }, []);

  // No Android o `automaticallyAdjustKeyboardInsets` nao existe e, com a tela
  // de ponta a ponta, a janela nao encolhe com o teclado: o formulario fica do
  // mesmo tamanho e nao tem para onde rolar. Aqui o fim do formulario ganha um
  // espaco do tamanho da parte que o teclado cobre, mais uma folga. Se a janela
  // encolher, a conta da zero e nada muda.
  const [androidKeyboardSpace, setAndroidKeyboardSpace] = useState(0);

  const reserveAndroidKeyboardSpace = useCallback((event) => {
    const scrollView = formScrollRef.current;
    const keyboardScreenTop = event?.endCoordinates?.screenY;

    if (!scrollView) {
      setAndroidKeyboardSpace(0);
      return;
    }

    if (typeof scrollView.measureInWindow !== 'function' || !Number.isFinite(keyboardScreenTop)) {
      setAndroidKeyboardSpace(event?.endCoordinates?.height || 0);
      return;
    }

    scrollView.measureInWindow((x, y, width, height) => {
      // O topo do teclado vem medido da tela inteira, e o `measureInWindow`
      // comeca abaixo da barra de status (visto no emulador: 54dp de diferenca).
      const keyboardTop = keyboardScreenTop - (StatusBar.currentHeight || 0);
      const covered = Math.ceil(y + height - keyboardTop);
      setAndroidKeyboardSpace(covered > 0 ? covered + ANDROID_KEYBOARD_GAP : 0);
    });
  }, []);

  useEffect(() => {
    const showSubscription = Keyboard.addListener('keyboardDidShow', (event) => {
      if (Platform.OS === 'android') {
        reserveAndroidKeyboardSpace(event);
      }
      keepNotesVisible();
    });
    const hideSubscription = Platform.OS === 'android'
      ? Keyboard.addListener('keyboardDidHide', () => setAndroidKeyboardSpace(0))
      : null;

    return () => {
      showSubscription.remove();
      hideSubscription?.remove();
    };
  }, [keepNotesVisible, reserveAndroidKeyboardSpace]);
  // "Hoje" fica congelado na montagem para os rotulos nao mudarem sozinhos
  // se o app ficar aberto durante a virada do dia.
  const todayRef = useRef(startOfLocalDay(new Date()));
  const [selectedDate, setSelectedDate] = useState(() => startOfLocalDay(new Date()));
  // 'lista' = hoje + proximos, cortado em AGENDA_VISIBLE_SECTIONS.
  // 'dia'   = so a data escolhida no calendario.
  const [agendaViewMode, setAgendaViewMode] = useState('lista');
  const [visibleSectionLimit, setVisibleSectionLimit] = useState(AGENDA_VISIBLE_SECTIONS);
  const [showDayPicker, setShowDayPicker] = useState(false);
  const [visibleCalendarMonth, setVisibleCalendarMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [calendarMarksByMonth, setCalendarMarksByMonth] = useState({});
  const calendarMarksCacheRef = useRef({});
  const calendarCacheGenerationRef = useRef(0);
  const calendarRequestIdsRef = useRef({});

  const [agendaWindow, setAgendaWindow] = useState(() => {
    const window = buildAgendaWindow(startOfLocalDay(new Date()));
    return { start: window.start, end: window.end };
  });
  // Espelha a janela para os handlers assincronos nao lerem closure velha.
  const windowRangeRef = useRef(agendaWindow);
  const [loadMoreState, setLoadMoreState] = useState('idle');

  const [appointments, setAppointments] = useState([]);
  const [clients, setClients] = useState([]);
  const [hasClientRecords, setHasClientRecords] = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [clientSearchLoading, setClientSearchLoading] = useState(false);
  const [selectedClientOption, setSelectedClientOption] = useState(null);
  const [services, setServices] = useState([]);
  const [serviceSearch, setServiceSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [expandedAppointmentId, setExpandedAppointmentId] = useState(null);
  const [actionPopoverPosition, setActionPopoverPosition] = useState(null);
  const [deleteConfirmationId, setDeleteConfirmationId] = useState(null);
  const [deletingAppointmentId, setDeletingAppointmentId] = useState(null);
  const [archiveConfirmationId, setArchiveConfirmationId] = useState(null);
  const [archivingAppointmentId, setArchivingAppointmentId] = useState(null);
  const [detailsAppointmentId, setDetailsAppointmentId] = useState(null);
  const [statusAnimationAppointmentId, setStatusAnimationAppointmentId] = useState(null);
  const [reduceMotionEnabled, setReduceMotionEnabled] = useState(false);
  const actionMenuAnimation = useRef(new Animated.Value(0)).current;
  const statusChangeAnimation = useRef(new Animated.Value(1)).current;

  const [modalVisible, setModalVisible] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingAppointmentId, setEditingAppointmentId] = useState(null);
  // Preco e duracao congelados do agendamento em edicao, como vieram da API.
  const [editingServiceSnapshots, setEditingServiceSnapshots] = useState([]);
  // Só vira true quando a usuaria pede o preco de hoje de proposito.
  const [refreshPrices, setRefreshPrices] = useState(false);
  const [durationEditorOpen, setDurationEditorOpen] = useState(false);
  const [discountEditorOpen, setDiscountEditorOpen] = useState(false);
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [startPickerMode, setStartPickerMode] = useState('date');
  const [conflictConfirmationVisible, setConflictConfirmationVisible] = useState(false);

  // Auxiliares da conta (#122), com o ultimo repasse de cada procedimento.
  const [professionals, setProfessionals] = useState([]);

  const [form, setForm] = useState({
    clientId: null,
    serviceIds: [],
    // Quem faz cada ocorrencia, alinhado com serviceIds; null e a dona.
    serviceAssignments: [],
    startAt: new Date(),
    // null = soma dos servicos; numero = ajuste so deste atendimento.
    durationMinutes: null,
    // null = sem desconto; { type: 'amount' | 'percent', value }.
    discount: null,
    depositPercent: DEFAULT_DEPOSIT_PERCENT,
    depositAmount: 0,
    depositMode: 'percent',
    isHomeService: false,
    notes: '',
  });
  // Forca o campo de sinal a redesenhar quando o valor externo nao muda de numero
  // mas o texto precisa voltar ao normalizado (chip 0% com campo zerado, reabrir o modal).
  const [depositSyncToken, setDepositSyncToken] = useState(0);

  const canSchedule = hasClientRecords && services.length > 0;
  const markedDates = calendarMarksByMonth[getMonthKey(visibleCalendarMonth)] || [];

  const animateNextLayout = useCallback(() => {
    if (reduceMotionEnabled) {
      return;
    }

    LayoutAnimation.configureNext({
      duration: ACTION_ANIMATION_DURATION,
      create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
      update: { type: LayoutAnimation.Types.easeInEaseOut },
      delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
    });
  }, [reduceMotionEnabled]);

  const closeAppointmentActions = useCallback(() => {
    actionMenuAnimation.stopAnimation();
    actionMenuAnimation.setValue(0);
    setExpandedAppointmentId(null);
    setActionPopoverPosition(null);
    setDeleteConfirmationId(null);
    setArchiveConfirmationId(null);
  }, [actionMenuAnimation]);

  useEffect(() => {
    let mounted = true;

    AccessibilityInfo.isReduceMotionEnabled().then((isEnabled) => {
      if (mounted) {
        setReduceMotionEnabled(isEnabled);
      }
    });

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotionEnabled);

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (expandedAppointmentId === null && detailsAppointmentId === null) {
      return undefined;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // O popover fica por cima dos detalhes, entao fecha primeiro.
      if (expandedAppointmentId !== null) {
        closeAppointmentActions();
        return true;
      }

      closeAppointmentDetails();
      return true;
    });

    return () => subscription.remove();
  }, [closeAppointmentActions, closeAppointmentDetails, detailsAppointmentId, expandedAppointmentId]);

  const snapshotById = useMemo(
    () => buildServiceSnapshotMap(editingServiceSnapshots),
    [editingServiceSnapshots],
  );

  // Na edicao o snapshot do agendamento vale mais que o catalogo de hoje; ver
  // appointmentPricing.js.
  const selectedServices = useMemo(
    () => resolveAppointmentServices({
      serviceIds: form.serviceIds,
      snapshotById,
      catalogServices: services,
      refreshPrices,
    }),
    [form.serviceIds, refreshPrices, services, snapshotById],
  );

  const searchedServiceOptions = useMemo(() => {
    const normalizedSearch = serviceSearch.trim().toLowerCase();
    return normalizedSearch
      ? services.filter((service) => service.name?.toLowerCase().includes(normalizedSearch))
      : [];
  }, [serviceSearch, services]);

  // O que ja esta no atendimento aparece na lista "No atendimento", com a
  // quantidade (#148); os chips ficam so com o resultado da busca.
  const selectedServiceGroups = useMemo(
    () => groupSelectedServices(selectedServices),
    [selectedServices],
  );

  // Trocar a selecao ou a quantidade volta a duracao ao padrao do novo
  // conjunto: o ajuste valia para o conjunto anterior. Trocar so quem faz ou
  // o repasse nao mexe na duracao.
  const updateSelectedServiceItems = useCallback((update, { resetDuration = true } = {}) => {
    setForm((prev) => {
      const current = buildServiceItems(prev.serviceIds, prev.serviceAssignments);
      const next = update(current);

      // Nada mudou (ex.: limite de procedimentos): nao mexe na duracao ajustada.
      if (next === current) {
        return prev;
      }

      return {
        ...prev,
        ...splitServiceItems(next),
        ...(resetDuration ? { durationMinutes: null } : {}),
      };
    });
  }, []);

  const updateServiceAssignment = useCallback((index, changes) => {
    updateSelectedServiceItems((items) => items.map((item, itemIndex) => (
      itemIndex === index ? { ...item, ...changes } : item
    )), { resetDuration: false });
  }, [updateSelectedServiceItems]);

  const serviceItems = useMemo(
    () => buildServiceItems(form.serviceIds, form.serviceAssignments),
    [form.serviceAssignments, form.serviceIds],
  );
  const payoutTotal = calculatePayoutTotal(serviceItems);

  // Auxiliar que ja estava no atendimento e foi removida continua com o nome.
  const professionalNameById = useMemo(() => {
    const names = new Map();
    editingServiceSnapshots.forEach((service) => {
      if (service.professionalId && service.professional?.name) {
        names.set(Number(service.professionalId), service.professional.name);
      }
    });
    professionals.forEach((professional) => names.set(Number(professional.id), professional.name));
    return names;
  }, [editingServiceSnapshots, professionals]);

  const showServiceAssignments = professionals.length > 0
    || serviceItems.some((item) => item.professionalId);
  const ownerOptionLabel = isStaffUser(sessionUser) ? 'Dona' : 'Você';

  const selectedServicesTotal = useMemo(
    () => calculateServicesTotal(selectedServices),
    [selectedServices],
  );

  // Tudo que depende do fim do atendimento (conflito local, intervalo exibido)
  // usa esta duracao, senao o app divergiria do servidor.
  const effectiveDuration = getEffectiveDuration(selectedServicesTotal.estimatedTime, form.durationMinutes);
  const hasCustomDuration = form.durationMinutes !== null;

  // O agendamento como esta salvo, para saber se ele ja tinha ajuste antes desta edicao.
  const editingAppointment = useMemo(
    () => (isEditing
      ? appointments.find((item) => String(item.id) === String(editingAppointmentId)) || null
      : null),
    [appointments, editingAppointmentId, isEditing],
  );
  const accountSettings = useAccountSettings();
  // Confirmacao pelo WhatsApp (#159): so a dona, porque o link abre o
  // WhatsApp do aparelho, e no celular da funcionaria seria o dela.
  const canConfirmByWhatsApp = accountSettings.whatsappConfirmationEnabled && !isStaffUser(sessionUser);
  const isDurationAdjustable = canAdjustDuration(accountSettings, editingAppointment);
  const isDiscountAvailable = canApplyDiscount(accountSettings, editingAppointment);
  const isHomeServiceAvailable = canMarkHomeService(accountSettings, editingAppointment);

  // O desconto sai da soma dos servicos (snapshot ou preco de hoje), entao o %
  // acompanha um reajuste e o R$ fica. Sinal e "falta pagar" valem sobre o total.
  const discountAmount = calculateDiscountAmount(selectedServicesTotal.price, form.discount);
  const discountedTotal = calculateDiscountedTotal(selectedServicesTotal.price, form.discount);
  const discountError = getDiscountError(selectedServicesTotal.price, form.discount);

  const catalogTotal = useMemo(
    () => calculateServicesTotal(resolveAppointmentServices({
      serviceIds: form.serviceIds,
      snapshotById,
      catalogServices: services,
      refreshPrices: true,
    })),
    [form.serviceIds, services, snapshotById],
  );

  // A oferta de atualizar so aparece quando o catalogo divergiu de verdade do
  // que foi combinado - em agendamento sem reajuste no meio, a linha nem existe.
  const showCatalogPriceUpdate = useMemo(
    () => isEditing && hasCatalogPriceUpdate({
      serviceIds: form.serviceIds,
      snapshotById,
      catalogServices: services,
    }),
    [form.serviceIds, isEditing, services, snapshotById],
  );

  const selectedDepositAmount = useMemo(
    () => roundCurrency(Number(form.depositAmount || 0)),
    [form.depositAmount],
  );

  const selectedRemainingAmount = useMemo(
    () => calculateRemainingAmount(discountedTotal, selectedDepositAmount),
    [discountedTotal, selectedDepositAmount],
  );

  const applyClientOptions = (nextClients) => {
    setClients((previousClients) => {
      const selected = selectedClientOption && Number(selectedClientOption.id) === Number(form.clientId)
        ? selectedClientOption
        : previousClients.find((item) => Number(item.id) === Number(form.clientId));

      if (selected && !nextClients.some((item) => Number(item.id) === Number(selected.id))) {
        return [selected, ...nextClients];
      }

      return nextClients;
    });
  };

  const activeAppointments = useMemo(
    () => appointments.filter((item) => !isCanceledAppointment(item)),
    [appointments],
  );

  // Busca pelo id em vez de guardar o objeto: assim os detalhes acompanham
  // mudancas de status feitas de dentro do proprio modal.
  const detailsAppointment = useMemo(
    () => appointments.find((item) => String(item.id) === String(detailsAppointmentId)) || null,
    [appointments, detailsAppointmentId],
  );

  const allSections = useMemo(() => buildAgendaSections({
    appointments,
    windowStart: agendaWindow.start,
    windowEnd: agendaWindow.end,
    referenceDate: todayRef.current,
    // So no modo dia: no modo lista, um dia escolhido antes nao pode injetar secao.
    focusedDate: agendaViewMode === 'dia' ? selectedDate : null,
  }), [appointments, agendaWindow, agendaViewMode, selectedDate]);

  const sections = useMemo(() => selectAgendaSections(allSections, {
    mode: agendaViewMode,
    selectedDateKey: getLocalDateKey(selectedDate),
    limit: visibleSectionLimit,
  }), [allSections, agendaViewMode, selectedDate, visibleSectionLimit]);

  // O resumo do topo acompanha o que esta na tela, nao a janela carregada.
  const windowSummary = useMemo(() => summarizeAgendaSections(sections), [sections]);

  // O botao redondo do WhatsApp (acima do "+") abre a confirmacao no proximo
  // dia com atendimento agendado ja carregado: em geral amanha, num sabado pode
  // ser a segunda. Sem nenhum, abre em amanha. Usa o hoje de verdade, e nao o
  // `todayRef`: com o app aberto de um dia para o outro, abriria num dia que ja
  // chegou e ela mandaria "confirmar seu horario hoje" para quem ja foi atendida.
  const openConfirmAppointments = () => {
    const now = new Date();
    const dateKey = getConfirmationEntrySectionKey(allSections, getLocalDateKey(now))
      || getLocalDateKey(addLocalDays(now, 1));

    closeAppointmentActions();
    navigation.navigate('ConfirmAppointments', { dateKey });
  };

  // A confirmacao acontece em outra tela; a resposta dela chega aqui para o
  // card mostrar "Confirmada" sem recarregar a agenda.
  useEffect(() => subscribeAppointmentUpdates((updated) => {
    setAppointments((previous) => (
      previous.some((item) => String(item.id) === String(updated.id))
        ? sortAppointments(previous.map((item) => (
          String(item.id) === String(updated.id) ? updated : item
        )))
        : previous
    ));
  }), []);

  const hasAnyAppointmentInWindow = useMemo(
    () => allSections.some((section) => section.data.some((item) => !isDayPlaceholder(item))),
    [allSections],
  );

  // Sem nada na janela inteira, o estado vazio grande (com os atalhos de cadastro)
  // substitui a lista. Senao apareceria junto do placeholder do dia, duplicado.
  const isAgendaEmpty = agendaViewMode === 'lista' && !hasAnyAppointmentInWindow;
  const listSections = isAgendaEmpty ? [] : sections;

  const isWindowShowingToday = isWithinWindow(
    todayRef.current,
    agendaWindow.start,
    agendaWindow.end,
  );

  const showTodayButton = agendaViewMode === 'dia' || !isWindowShowingToday;

  // A setinha some so quando nao ha mais nada: nem secao carregada, nem dia adiante.
  const canShowMoreSections = agendaViewMode === 'lista'
    && (allSections.length > sections.length || loadMoreState !== 'exhausted');

  const canCollapseSections = agendaViewMode === 'lista'
    && visibleSectionLimit > AGENDA_VISIBLE_SECTIONS;

  // A legenda tem que descrever o que esta na tela, nao a janela carregada.
  const visibleRangeLabel = useMemo(() => {
    if (sections.length === 0) {
      return formatShortDate(selectedDate);
    }

    const first = formatShortDate(sections[0].date);
    const last = formatShortDate(sections[sections.length - 1].date);
    return first === last ? first : `${first} a ${last}`;
  }, [sections, selectedDate]);

  const loadClientAvailability = async () => {
    try {
      const response = await api.get('/clients/search', {
        params: { page: 1, limit: 1 },
      });

      const hasRecords = Number(response.data.total || 0) > 0;
      setHasClientRecords(hasRecords);
      return hasRecords;
    } catch (error) {
      console.error('Erro ao verificar clientes:', error.response?.data || error.message);
      if (!isSessionExpiredError(error)) {
        setHasClientRecords(false);
      }
      return false;
    }
  };

  const loadClientOptions = async (search = '') => {
    const normalizedSearch = search.trim();

    if (!normalizedSearch) {
      setClients(selectedClientOption ? [selectedClientOption] : []);
      setClientSearchLoading(false);
      return selectedClientOption ? [selectedClientOption] : [];
    }

    setClientSearchLoading(true);

    try {
      const response = await api.get('/clients/search', {
        params: {
          page: 1,
          limit: CLIENT_SEARCH_LIMIT,
          search: normalizedSearch,
        },
      });

      const nextClients = response.data.clients || [];
      applyClientOptions(nextClients);

      if (nextClients.length > 0) {
        setHasClientRecords(true);
      }

      return nextClients;
    } catch (error) {
      console.error('Erro ao buscar clientes:', error.response?.data || error.message);
      if (!isSessionExpiredError(error)) {
        setClients([]);
      }
      return [];
    } finally {
      setClientSearchLoading(false);
    }
  };

  const loadServices = async () => {
    const response = await api.get('/services/search/active');
    setServices(response.data || []);
  };

  // Recursos opcionais que a dona liga em Configuracoes (desconto, duracao
  // flexivel). Falhar aqui nao pode travar a agenda: fica a ultima leitura.
  const syncAccountSettings = () => {
    refreshAccountSettings().catch((error) => {
      if (!isSessionExpiredError(error)) {
        console.error('Erro ao atualizar recursos opcionais:', error.response?.data || error.message);
      }
    });
  };

  // Sem auxiliar (ou se a lista falhar) o formulario fica como sempre foi.
  const loadProfessionals = async () => {
    try {
      setProfessionals(await listProfessionals());
    } catch (error) {
      if (!isSessionExpiredError(error)) {
        console.error('Erro ao carregar auxiliares:', error.response?.data || error.message);
      }
    }
  };

  const loadClientsAndServices = async () => {
    await Promise.all([
      loadClientAvailability(),
      loadServices(),
      loadProfessionals(),
    ]);

    setClients([]);
    setSelectedClientOption(null);
  };

  const applyWindowRange = (start, end) => {
    windowRangeRef.current = { start, end };
    setAgendaWindow({ start, end });
  };

  // Recarrega a janela inteira ancorada em uma data. Usado no bootstrap, no
  // refresh e quando o seletor pede um dia longe do que esta carregado.
  const loadAgendaWindow = async (anchorDate, { isRefresh = false, keepRange = false } = {}) => {
    if (!isRefresh) {
      setLoading(true);
    }

    try {
      const range = keepRange
        ? {
          start: windowRangeRef.current.start,
          end: windowRangeRef.current.end,
          from: windowRangeRef.current.start.toISOString(),
          to: windowRangeRef.current.end.toISOString(),
        }
        : buildAgendaWindow(anchorDate);

      const data = await listAppointments({ from: range.from, to: range.to });
      applyWindowRange(range.start, range.end);
      setAppointments(sortAppointments(data));
      setLoadMoreState('idle');
    } catch (error) {
      console.error('Erro ao carregar agenda:', error.response?.data || error.message);
      if (!isSessionExpiredError(error)) {
        Alert.alert('Erro', 'Não foi possível carregar a agenda.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const getMaxAgendaEnd = () => endOfLocalDay(
    addLocalDays(todayRef.current, AGENDA_MAX_LOOKAHEAD_DAYS),
  );

  // Anexa blocos contiguos ate cobrir `desiredEnd`, sem recarregar o que ja veio.
  const extendAgendaWindowTo = async (desiredEnd) => {
    const maxEnd = getMaxAgendaEnd();
    const limit = desiredEnd.getTime() > maxEnd.getTime() ? maxEnd : desiredEnd;

    if (windowRangeRef.current.end.getTime() >= limit.getTime()) {
      setLoadMoreState(
        windowRangeRef.current.end.getTime() >= maxEnd.getTime() ? 'exhausted' : 'idle',
      );
      return;
    }

    setLoadMoreState('loading');

    try {
      let cursor = windowRangeRef.current.end;

      while (cursor.getTime() < limit.getTime()) {
        const block = getNextAgendaWindowBlock(cursor, limit);
        if (!block) break;

        // eslint-disable-next-line no-await-in-loop
        const data = await listAppointments({ from: block.from, to: block.to });
        setAppointments((previous) => sortAppointments(mergeAppointmentsById(previous, data)));
        applyWindowRange(windowRangeRef.current.start, block.end);
        cursor = block.end;
      }

      setLoadMoreState(
        windowRangeRef.current.end.getTime() >= maxEnd.getTime() ? 'exhausted' : 'idle',
      );
    } catch (error) {
      console.error('Erro ao carregar mais dias:', error.response?.data || error.message);
      setLoadMoreState('error');
    }
  };

  const extendAgendaWindow = () => extendAgendaWindowTo(
    endOfLocalDay(addLocalDays(windowRangeRef.current.end, AGENDA_WINDOW_DAYS)),
  );

  // Garante que a data esteja na janela: estende quando esta logo adiante,
  // reancora quando esta no passado ou muito longe.
  const ensureDateVisible = async (date) => {
    const target = startOfLocalDay(date);
    const { start, end } = windowRangeRef.current;

    if (isWithinWindow(target, start, end)) {
      return;
    }

    const oneBlockAhead = endOfLocalDay(addLocalDays(end, AGENDA_WINDOW_DAYS));

    if (target.getTime() > end.getTime() && target.getTime() <= oneBlockAhead.getTime()) {
      await extendAgendaWindowTo(endOfLocalDay(addLocalDays(target, AGENDA_WINDOW_DAYS)));
      return;
    }

    await loadAgendaWindow(target);
  };

  const isWithinLoadedWindow = (dateValue) => isWithinWindow(
    dateValue,
    windowRangeRef.current.start,
    windowRangeRef.current.end,
  );

  const loadCalendarMarks = useCallback(async (monthValue, { force = false } = {}) => {
    const normalizedMonth = new Date(
      monthValue.getFullYear(),
      monthValue.getMonth(),
      1,
    );
    const monthKey = getMonthKey(normalizedMonth);
    const cachedMarks = calendarMarksCacheRef.current[monthKey];

    if (!force && cachedMarks) {
      setCalendarMarksByMonth((previous) => ({ ...previous, [monthKey]: cachedMarks }));
      return cachedMarks;
    }

    const requestGeneration = calendarCacheGenerationRef.current;
    const requestId = (calendarRequestIdsRef.current[monthKey] || 0) + 1;
    calendarRequestIdsRef.current[monthKey] = requestId;

    try {
      const { from, to } = buildCalendarGridUtcRange(normalizedMonth);
      const data = await listAppointments({ from, to });
      const nextMarks = [...new Set(
        data
          .filter((appointment) => ['scheduled', 'completed'].includes(appointment.status))
          .map((appointment) => getLocalDateKey(appointment.startAt)),
      )].sort();

      if (
        calendarCacheGenerationRef.current !== requestGeneration
        || calendarRequestIdsRef.current[monthKey] !== requestId
      ) {
        return calendarMarksCacheRef.current[monthKey] || [];
      }

      calendarMarksCacheRef.current[monthKey] = nextMarks;
      setCalendarMarksByMonth((previous) => ({ ...previous, [monthKey]: nextMarks }));
      return nextMarks;
    } catch (error) {
      console.error('Erro ao carregar marcadores da agenda:', error.response?.data || error.message);
      return cachedMarks || [];
    }
  }, []);

  const refreshCalendarMarksForDates = useCallback(async (dateValues) => {
    if (dateValues.filter(Boolean).length === 0) {
      return;
    }

    // A grade de 42 dias inclui datas dos meses vizinhos. Limpar o cache inteiro
    // evita deixar um marcador de borda desatualizado após mover ou excluir.
    calendarCacheGenerationRef.current += 1;
    calendarMarksCacheRef.current = {};
    setCalendarMarksByMonth({});
    await loadCalendarMarks(visibleCalendarMonth, { force: true });
  }, [loadCalendarMarks, visibleCalendarMonth]);

  const handleVisibleMonthChange = useCallback((nextMonth) => {
    const normalizedMonth = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1);
    setVisibleCalendarMonth(normalizedMonth);
    loadCalendarMarks(normalizedMonth);
  }, [loadCalendarMarks]);

  const openDayPicker = () => {
    const nextMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
    setVisibleCalendarMonth(nextMonth);
    setShowDayPicker(true);
    loadCalendarMarks(nextMonth);
  };

  // Escolher uma data no calendario filtra a agenda naquele dia, e so nele.
  const handlePickDate = async (pickedDate) => {
    setShowDayPicker(false);
    const target = startOfLocalDay(pickedDate);
    closeAppointmentActions();
    animateNextLayout();
    setSelectedDate(target);
    setVisibleCalendarMonth(new Date(target.getFullYear(), target.getMonth(), 1));
    setAgendaViewMode('dia');
    await ensureDateVisible(target);
  };

  const handleBackToToday = async () => {
    const today = todayRef.current;
    closeAppointmentActions();
    animateNextLayout();
    setSelectedDate(today);
    setVisibleCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setAgendaViewMode('lista');
    setVisibleSectionLimit(AGENDA_VISIBLE_SECTIONS);

    if (!isWithinLoadedWindow(today)) {
      await loadAgendaWindow(today);
    }
  };

  const handleShowMoreSections = () => {
    animateNextLayout();
    const nextLimit = visibleSectionLimit + AGENDA_SECTIONS_STEP;
    setVisibleSectionLimit(nextLimit);

    // Acabaram os dias ja carregados: busca o proximo bloco antes que ela chegue nele.
    if (nextLimit >= allSections.length && loadMoreState === 'idle') {
      extendAgendaWindow();
    }
  };

  const handleCollapseSections = () => {
    animateNextLayout();
    closeAppointmentActions();
    setVisibleSectionLimit(AGENDA_VISIBLE_SECTIONS);
  };

  // Depois de salvar, so mexe na view se o dia salvo nao estiver a vista.
  // Assim criar para hoje nao tira amanha da tela, e criar para daqui a 20 dias
  // ainda mostra o que acabou de ser criado.
  const revealSavedAppointment = async (startAt) => {
    if (sections.some((section) => section.key === getLocalDateKey(startAt))) {
      return;
    }

    const target = startOfLocalDay(startAt);
    animateNextLayout();
    setSelectedDate(target);
    setVisibleCalendarMonth(new Date(target.getFullYear(), target.getMonth(), 1));
    setAgendaViewMode('dia');
    await ensureDateVisible(target);
  };

  useEffect(() => {
    const bootstrap = async () => {
      // A agenda sempre abre em hoje: a janela de 30 dias ja traz os proximos
      // atendimentos, entao nao existe mais o pulo para o proximo dia ocupado.
      const today = todayRef.current;
      const initialMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      setSelectedDate(today);
      setVisibleCalendarMonth(initialMonth);

      try {
        await Promise.all([
          loadClientsAndServices(),
          loadAgendaWindow(today),
          loadCalendarMarks(initialMonth),
        ]);
      } catch (error) {
        if (!isSessionExpiredError(error)) {
          Alert.alert('Erro', 'Não foi possível carregar os dados iniciais da agenda.');
        }
        setLoading(false);
      }
    };

    bootstrap();
    syncAccountSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A aba Agenda nao desmonta enquanto ela cadastra, edita ou exclui servicos
  // em outra tela, entao o catalogo e recarregado sempre que a agenda volta ao
  // foco. O primeiro foco fica com o bootstrap. As preferencias da conta vem
  // junto: a dona pode ter ligado um recurso em outro aparelho.
  const hasFocusedOnceRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }

      loadServices().catch((error) => {
        console.error('Erro ao atualizar serviços:', error.response?.data || error.message);
      });
      // Auxiliar cadastrada em Configuracoes aparece ao voltar para a agenda.
      loadProfessionals();
      syncAccountSettings();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  useEffect(() => {
    if (!modalVisible) {
      return undefined;
    }

    const timeoutId = setTimeout(() => {
      if (clientSearch.trim()) {
        loadClientOptions(clientSearch);
        return;
      }

      setClients(selectedClientOption ? [selectedClientOption] : []);
      setClientSearchLoading(false);
    }, clientSearch.trim() ? 300 : 0);

    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalVisible, clientSearch]);

  useEffect(() => {
    if (!modalVisible || form.depositMode !== 'percent') {
      return;
    }

    const percent = form.depositPercent ?? DEFAULT_DEPOSIT_PERCENT;
    const nextDepositAmount = calculateDepositAmount(discountedTotal, percent);

    setForm((prev) => (
      isSameCurrencyAmount(prev.depositAmount, nextDepositAmount)
        ? prev
        : { ...prev, depositAmount: nextDepositAmount }
    ));
  }, [discountedTotal, form.depositMode, form.depositPercent, modalVisible]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadClientsAndServices(),
        loadAgendaWindow(selectedDate, { isRefresh: true, keepRange: true }),
        loadCalendarMarks(visibleCalendarMonth, { force: true }),
      ]);
    } catch (error) {
      console.error('Erro ao atualizar agenda:', error.response?.data || error.message);
      if (!isSessionExpiredError(error)) {
        Alert.alert('Erro', 'Não foi possível atualizar os dados da agenda.');
      }
    } finally {
      setRefreshing(false);
    }
  };

  const openCreateModal = async () => {
    setClientSearch('');
    setServiceSearch('');
    setClients([]);
    setSelectedClientOption(null);
    const hasClients = await loadClientAvailability();

    if (!hasClients || services.length === 0) {
      Alert.alert(
        'Dados necessários',
        'Cadastre ao menos 1 cliente e 1 serviço para criar agendamentos.',
      );
      return;
    }

    const defaultStartAt = new Date(selectedDate);
    defaultStartAt.setHours(DAY_START_HOUR, 0, 0, 0);

    setIsEditing(false);
    setEditingAppointmentId(null);
    setEditingServiceSnapshots([]);
    setRefreshPrices(false);
    setDurationEditorOpen(false);
    setDiscountEditorOpen(false);
    setForm({
      clientId: null,
      serviceIds: [],
      serviceAssignments: [],
      startAt: defaultStartAt,
      durationMinutes: null,
      discount: null,
      depositPercent: DEFAULT_DEPOSIT_PERCENT,
      depositAmount: 0,
      depositMode: 'percent',
      isHomeService: false,
      notes: '',
    });
    setDepositSyncToken((token) => token + 1);

    setModalVisible(true);
  };

  const openEditModal = async (appointment) => {
    animateNextLayout();
    closeAppointmentActions();
    setIsEditing(true);
    setEditingAppointmentId(appointment.id);
    setEditingServiceSnapshots(getAppointmentServices(appointment));
    setRefreshPrices(false);
    setDurationEditorOpen(false);
    setDiscountEditorOpen(false);
    setClientSearch('');
    setServiceSearch('');
    const appointmentServiceIds = getAppointmentServiceIds(appointment);
    const appointmentDepositAmount = roundCurrency(Number(appointment.depositAmount || 0));
    // O sinal em % foi calculado sobre o total com desconto, nao sobre a soma.
    const appointmentDepositPercent = inferDepositPercent(
      appointmentDepositAmount,
      getAppointmentTotal(appointment),
      DEPOSIT_PERCENT_OPTIONS,
    );
    const appointmentClient = {
      id: appointment.clientId,
      name: appointment.clientName || 'Cliente',
      lastName: '',
    };

    setSelectedClientOption(appointmentClient);
    setClients([appointmentClient]);

    setForm({
      clientId: appointment.clientId,
      serviceIds: appointmentServiceIds,
      serviceAssignments: getAssignmentsFromServices(getAppointmentServices(appointment)),
      startAt: new Date(appointment.startAt),
      durationMinutes: getInitialCustomDuration(appointment),
      discount: getInitialDiscount(appointment),
      depositPercent: appointmentDepositPercent,
      depositAmount: appointmentDepositAmount,
      depositMode: appointmentDepositPercent === null ? 'manual' : 'percent',
      isHomeService: appointment.isHomeService === true,
      notes: appointment.notes || '',
    });
    setDepositSyncToken((token) => token + 1);

    setModalVisible(true);
  };

  const closeModal = React.useCallback(() => {
    notesFocusedRef.current = false;
    setModalVisible(false);
    setShowStartPicker(false);
    setStartPickerMode('date');
    setSubmitting(false);
    setConflictConfirmationVisible(false);
    setClientSearch('');
    setServiceSearch('');
    setClientSearchLoading(false);
    setEditingServiceSnapshots([]);
    setRefreshPrices(false);
    setDurationEditorOpen(false);
    setDiscountEditorOpen(false);
  }, []);

  const openStartPicker = (mode) => {
    setStartPickerMode(mode);
    setShowStartPicker(true);
  };

  const applyStartPickerValue = (pickedDate) => {
    if (startPickerMode === 'date') {
      setForm((prev) => {
        const nextStartAt = new Date(prev.startAt);
        nextStartAt.setFullYear(pickedDate.getFullYear(), pickedDate.getMonth(), pickedDate.getDate());
        return { ...prev, startAt: nextStartAt };
      });
      return;
    }

    setForm((prev) => {
      const nextStartAt = new Date(prev.startAt);
      nextStartAt.setHours(pickedDate.getHours(), pickedDate.getMinutes(), 0, 0);
      return { ...prev, startAt: nextStartAt };
    });
  };

  const handleStartPickerConfirm = (pickedDate) => {
    setShowStartPicker(false);
    applyStartPickerValue(pickedDate);
    setStartPickerMode('date');
  };

  const handleStartPickerCancel = React.useCallback(() => {
    setShowStartPicker(false);
    setStartPickerMode('date');
  }, []);

  useEffect(() => {
    if (!modalVisible) {
      return undefined;
    }

    const backSubscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showStartPicker) {
        handleStartPickerCancel();
        return true;
      }

      if (submitting) {
        return true;
      }

      if (conflictConfirmationVisible) {
        setConflictConfirmationVisible(false);
        return true;
      }

      closeModal();
      return true;
    });

    return () => backSubscription.remove();
  }, [
    closeModal,
    conflictConfirmationVisible,
    handleStartPickerCancel,
    modalVisible,
    showStartPicker,
    submitting,
  ]);

  const handleDepositPercentPress = (percent) => {
    setForm((prev) => ({
      ...prev,
      depositPercent: percent,
      depositAmount: calculateDepositAmount(discountedTotal, percent),
      depositMode: 'percent',
    }));
    setDepositSyncToken((token) => token + 1);
  };

  // O texto e a posicao do cursor ficam com o useCurrencyInput; aqui so entra o numero.
  const handleDepositAmountChange = useCallback((amount) => {
    setForm((prev) => ({
      ...prev,
      depositPercent: null,
      depositAmount: amount,
      depositMode: 'manual',
    }));
  }, []);

  const depositInput = useCurrencyInput({
    value: form.depositAmount,
    syncToken: depositSyncToken,
    onChangeValue: handleDepositAmountChange,
  });

  const toggleDurationEditor = () => {
    animateNextLayout();
    setDurationEditorOpen((previous) => !previous);
  };

  const openDiscountEditor = () => {
    animateNextLayout();
    setDiscountEditorOpen(true);
  };

  const handleDiscountChange = (discount) => {
    setForm((prev) => ({ ...prev, discount }));
  };

  const removeDiscount = () => {
    animateNextLayout();
    setDiscountEditorOpen(false);
    setForm((prev) => ({ ...prev, discount: null }));
  };

  // Vem da barrinha, do campo digitado ou do "voltar ao padrao".
  const handleDurationChange = (minutes) => {
    setForm((prev) => ({
      ...prev,
      durationMinutes: normalizeCustomDuration({
        defaultMinutes: selectedServicesTotal.estimatedTime,
        minutes,
      }),
    }));
  };

  const hasLocalAppointmentConflict = () => {
    if (!form.startAt || effectiveDuration <= 0) {
      return false;
    }

    const nextStartAt = form.startAt;
    const nextEndAt = calculateEndAt(nextStartAt, effectiveDuration);

    return activeAppointments.some((appointment) => {
      if (isEditing && String(appointment.id) === String(editingAppointmentId)) {
        return false;
      }

      return hasTimeOverlap(
        nextStartAt,
        nextEndAt,
        new Date(appointment.startAt),
        new Date(appointment.endAt),
      );
    });
  };

  const showAppointmentConflictFeedback = () => {
    setShowStartPicker(false);
    setStartPickerMode('date');
    setConflictConfirmationVisible(true);
  };

  const handleSaveAppointment = async (allowConflict = false) => {
    if (submitting) {
      return;
    }

    if (!form.clientId || form.serviceIds.length === 0 || !form.startAt) {
      Alert.alert('Campos obrigatórios', 'Selecione cliente, serviço e horário.');
      return;
    }

    const finalDepositAmount = roundCurrency(Number(form.depositAmount || 0));

    if (!Number.isFinite(finalDepositAmount) || finalDepositAmount < 0) {
      Alert.alert('Sinal inválido', 'Informe um valor de sinal válido.');
      return;
    }

    if (discountError) {
      Alert.alert('Desconto inválido', discountError);
      return;
    }

    if (finalDepositAmount > roundCurrency(discountedTotal)) {
      Alert.alert('Sinal inválido', 'O valor do sinal não pode ser maior que o valor total do agendamento.');
      return;
    }

    // A API exige o repasse de toda linha com auxiliar (0 vale). Da
    // funcionaria, nao: o servidor completa com o ultimo valor.
    const missingPayoutIndex = canSeePayouts ? findMissingPayoutIndex(serviceItems) : -1;
    if (missingPayoutIndex !== -1) {
      const missingItem = serviceItems[missingPayoutIndex];
      const missingService = selectedServices[missingPayoutIndex];
      Alert.alert(
        'Falta o repasse',
        `Digite quanto repassar para ${professionalNameById.get(Number(missingItem.professionalId)) || 'a auxiliar'}${missingService?.name ? ` em ${missingService.name}` : ''}.`,
      );
      return;
    }

    if (!allowConflict && hasLocalAppointmentConflict()) {
      showAppointmentConflictFeedback();
      return;
    }

    const payload = {
      clientId: form.clientId,
      // So `services`: com `serviceIds` junto a API ignoraria quem faz (#122).
      services: buildServicesPayload(serviceItems),
      startAt: form.startAt.toISOString(),
      depositAmount: finalDepositAmount,
      notes: form.notes,
      ...(allowConflict ? { allowConflict: true } : {}),
      // Sem a flag a API preserva o preco congelado; ela so vai quando a
      // usuaria pediu o reajuste na propria tela.
      ...(isEditing && refreshPrices ? { refreshPrices: true } : {}),
      // Na edicao vai sempre, porque `null` e o que devolve um atendimento
      // ajustado ao padrao; ausente, a API preservaria o ajuste.
      ...(hasCustomDuration || isEditing ? { durationMinutes: form.durationMinutes } : {}),
      // Mesma regra: na edicao vai sempre, e `null` e o que remove o desconto.
      ...(form.discount || isEditing
        ? { discount: form.discount ? { type: form.discount.type, value: form.discount.value } : null }
        : {}),
      // Mesma regra: na edicao vai sempre, para desmarcar tambem chegar a API.
      ...(form.isHomeService || isEditing ? { isHomeService: form.isHomeService } : {}),
    };

    setConflictConfirmationVisible(false);
    setSubmitting(true);

    // Com auxiliar no atendimento, o "ultimo repasse" mudou: recarrega a lista
    // para o proximo agendamento ja sugerir o valor novo, e nao o de antes.
    const refreshPayoutSuggestions = () => {
      if (payload.services.some((item) => item.professionalId)) {
        loadProfessionals();
      }
    };

    if (isEditing && editingAppointmentId) {
      const previousAppointment = appointments.find((item) => (
        String(item.id) === String(editingAppointmentId)
      ));

      try {
        const updated = await updateAppointment(editingAppointmentId, payload);
        setAppointments((prev) => {
          const withoutEditedAppointment = prev.filter((item) => (
            String(item.id) !== String(editingAppointmentId)
          ));

          return isWithinLoadedWindow(updated.startAt)
            ? sortAppointments([...withoutEditedAppointment, updated])
            : sortAppointments(withoutEditedAppointment);
        });
        closeModal();
        refreshCalendarMarksForDates([previousAppointment?.startAt, updated.startAt]);
        revealSavedAppointment(updated.startAt);
        refreshPayoutSuggestions();
      } catch (error) {
        if (!allowConflict && isAppointmentConflictError(error)) {
          showAppointmentConflictFeedback();
          return;
        }

        Alert.alert('Erro', getAppointmentErrorMessage(error, 'Não foi possível atualizar agendamento.'));
      } finally {
        setSubmitting(false);
      }

      return;
    }

    try {
      const created = await createAppointment(payload);
      if (isWithinLoadedWindow(created.startAt)) {
        setAppointments((prev) => sortAppointments([...prev, created]));
      }
      closeModal();
      refreshCalendarMarksForDates([created.startAt]);
      revealSavedAppointment(created.startAt);
      refreshPayoutSuggestions();
    } catch (error) {
      if (!allowConflict && isAppointmentConflictError(error)) {
        showAppointmentConflictFeedback();
        return;
      }

      Alert.alert('Erro', getAppointmentErrorMessage(error, 'Não foi possível criar agendamento.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (appointmentId, nextStatus) => {
    const previousItem = appointments.find((item) => String(item.id) === String(appointmentId));
    if (!previousItem || previousItem.status === nextStatus) {
      return;
    }

    animateNextLayout();
    closeAppointmentActions();

    const isRestoring = isCanceledAppointment(previousItem) && nextStatus === 'scheduled';

    if ((nextStatus === 'completed' || isRestoring) && !reduceMotionEnabled) {
      setStatusAnimationAppointmentId(appointmentId);
      statusChangeAnimation.setValue(0);
      Animated.timing(statusChangeAnimation, {
        toValue: 1,
        duration: ACTION_ANIMATION_DURATION,
        useNativeDriver: true,
      }).start(() => setStatusAnimationAppointmentId(null));
    }

    setAppointments((prev) => sortAppointments(prev.map((item) => (
      String(item.id) === String(appointmentId) ? { ...item, status: nextStatus } : item
    ))));

    try {
      const updated = await updateAppointmentStatus(appointmentId, nextStatus);

      animateNextLayout();
      setAppointments((prev) => sortAppointments(prev.map((item) => (
        String(item.id) === String(appointmentId) ? updated : item
      ))));

      if (isCanceledAppointment(previousItem) !== isCanceledAppointment(updated)) {
        refreshCalendarMarksForDates([previousItem.startAt, updated.startAt]);
      }
    } catch (error) {
      animateNextLayout();
      setAppointments((prev) => sortAppointments(prev.map((item) => (
        String(item.id) === String(appointmentId) ? previousItem : item
      ))));

      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível atualizar status.');
    }
  };

  const showAppointmentActions = (appointment, position) => {
    setExpandedAppointmentId(appointment.id);
    setActionPopoverPosition(position);
    setDeleteConfirmationId(null);

    if (reduceMotionEnabled) {
      actionMenuAnimation.setValue(1);
      return;
    }

    actionMenuAnimation.setValue(0);
    Animated.timing(actionMenuAnimation, {
      toValue: 1,
      duration: ACTION_ANIMATION_DURATION,
      useNativeDriver: true,
    }).start();
  };

  const toggleAppointmentActions = (appointment) => {
    if (String(expandedAppointmentId) === String(appointment.id)) {
      closeAppointmentActions();
      return;
    }

    closeAppointmentActions();
    const actionButton = actionButtonRefs.current[String(appointment.id)];

    const positionPopover = (buttonX, buttonY, buttonWidth, buttonHeight, rootX, rootY, rootWidth, rootHeight) => {
      const popoverWidth = Math.min(
        ACTION_POPOVER_MAX_WIDTH,
        rootWidth - ACTION_POPOVER_SCREEN_MARGIN * 2,
      );
      const relativeButtonX = buttonX - rootX;
      const relativeButtonY = buttonY - rootY;
      const left = Math.min(
        Math.max(
          ACTION_POPOVER_SCREEN_MARGIN,
          relativeButtonX + buttonWidth - popoverWidth,
        ),
        rootWidth - popoverWidth - ACTION_POPOVER_SCREEN_MARGIN,
      );
      const belowTop = relativeButtonY + buttonHeight + 2;
      const availableBottom = rootHeight - bottomInset - 8;
      const opensBelow = belowTop + ACTION_POPOVER_ESTIMATED_HEIGHT <= availableBottom;

      showAppointmentActions(appointment, {
        left,
        top: opensBelow ? belowTop : undefined,
        bottom: opensBelow ? undefined : rootHeight - relativeButtonY + 2,
        width: popoverWidth,
        placement: opensBelow ? 'below' : 'above',
      });
    };

    if (!actionButton?.measureInWindow) {
      showAppointmentActions(appointment, {
        left: Math.max(ACTION_POPOVER_SCREEN_MARGIN, windowWidth - ACTION_POPOVER_MAX_WIDTH - 16),
        top: insets.top + 72,
        width: Math.min(ACTION_POPOVER_MAX_WIDTH, windowWidth - 32),
        placement: 'below',
      });
      return;
    }

    actionButton.measureInWindow((buttonX, buttonY, buttonWidth, buttonHeight) => {
      if (!screenRef.current?.measureInWindow) {
        positionPopover(
          buttonX,
          buttonY,
          buttonWidth,
          buttonHeight,
          0,
          0,
          windowWidth,
          windowHeight,
        );
        return;
      }

      screenRef.current.measureInWindow((rootX, rootY, rootWidth, rootHeight) => {
        positionPopover(
          buttonX,
          buttonY,
          buttonWidth,
          buttonHeight,
          rootX,
          rootY,
          rootWidth,
          rootHeight,
        );
      });
    });
  };

  const openDeleteConfirmation = (appointmentId) => {
    animateNextLayout();
    setDeleteConfirmationId(appointmentId);
  };

  const closeDeleteConfirmation = () => {
    animateNextLayout();
    setDeleteConfirmationId(null);
  };

  const handleDeleteAppointment = async (appointment) => {
    if (deletingAppointmentId !== null) {
      return;
    }

    setDeletingAppointmentId(appointment.id);

    try {
      const canceledAppointment = await updateAppointmentStatus(appointment.id, 'canceled');
      animateNextLayout();
      setAppointments((prev) => sortAppointments(prev.map((item) => (
        String(item.id) === String(appointment.id) ? canceledAppointment : item
      ))));
      closeAppointmentActions();
      // O cancelado continua na lista, entao os detalhes seguem validos: so
      // encerramos a confirmacao para o modal voltar a mostrar as acoes.
      setDeleteConfirmationId(null);
      refreshCalendarMarksForDates([appointment.startAt]);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível cancelar o atendimento.');
    } finally {
      setDeletingAppointmentId(null);
    }
  };

  const openArchiveConfirmation = (appointmentId) => {
    animateNextLayout();
    setDeleteConfirmationId(null);
    setArchiveConfirmationId(appointmentId);
  };

  const closeArchiveConfirmation = () => {
    animateNextLayout();
    setArchiveConfirmationId(null);
  };

  // Some com o atendimento de vez. A API so aceita cancelados e passa a excluir
  // arquivados das listagens, entao ele nao volta nem apos recarregar.
  const handleArchiveAppointment = async (appointment) => {
    if (archivingAppointmentId !== null) {
      return;
    }

    setArchivingAppointmentId(appointment.id);
    animateNextLayout();
    setAppointments((prev) => prev.filter((item) => String(item.id) !== String(appointment.id)));
    closeAppointmentActions();
    // Apagado some da lista, entao o modal de detalhes nao tem mais o que mostrar.
    closeAppointmentDetails();

    try {
      await archiveAppointment(appointment.id);
      // Sem refreshCalendarMarksForDates: cancelado nunca entrou nos marcadores.
    } catch (error) {
      animateNextLayout();
      setAppointments((prev) => (
        prev.some((item) => String(item.id) === String(appointment.id))
          ? prev
          : sortAppointments([...prev, appointment])
      ));
      Alert.alert('Erro', getAppointmentErrorMessage(error, 'Não foi possível apagar o atendimento.'));
    } finally {
      setArchivingAppointmentId(null);
    }
  };

  const openAppointmentDetails = (appointment) => {
    closeAppointmentActions();
    animateNextLayout();
    setDetailsAppointmentId(appointment.id);
  };

  const closeAppointmentDetails = useCallback(() => {
    animateNextLayout();
    setDetailsAppointmentId(null);
    setDeleteConfirmationId(null);
    setArchiveConfirmationId(null);
  }, [animateNextLayout]);

  // Um so despachante para as duas entradas (popover e modal de detalhes),
  // garantindo que a mesma acao se comporte igual venha de onde vier.
  const runAppointmentAction = (actionKey, appointment, { fromDetails = false } = {}) => {
    switch (actionKey) {
      case 'edit':
        if (fromDetails) closeAppointmentDetails();
        openEditModal(appointment);
        break;
      // Trocar status nao fecha os detalhes: o modal le do `appointments`, entao
      // o badge e a lista de acoes se atualizam na hora e da para desfazer ali mesmo.
      case 'complete':
        handleStatusChange(appointment.id, 'completed');
        break;
      case 'reschedule':
      case 'restore':
        handleStatusChange(appointment.id, 'scheduled');
        break;
      // Cancelar e apagar pedem confirmacao. Ela e renderizada no mesmo lugar de
      // onde a acao partiu, entao aqui so marcamos qual confirmacao esta ativa.
      case 'cancel':
        openDeleteConfirmation(appointment.id);
        break;
      case 'archive':
        openArchiveConfirmation(appointment.id);
        break;
      default:
        break;
    }
  };

  // Usado pelo popover e pelo modal de detalhes, a partir da mesma lista.
  const renderAppointmentActionList = (appointment, { fromDetails = false } = {}) => (
    getAppointmentActions(appointment.status).map((action) => (
      <TouchableOpacity
        key={action.key}
        style={styles.actionMenuItem}
        onPress={() => runAppointmentAction(action.key, appointment, { fromDetails })}
        accessibilityRole="button"
        accessibilityLabel={action.label}
      >
        <Ionicons name={action.icon} size={18} color={ACTION_TONE_COLORS[action.tone]} />
        <Text style={[
          styles.actionMenuText,
          action.tone === 'destructive' && styles.destructiveActionText,
        ]}>
          {action.label}
        </Text>
      </TouchableOpacity>
    ))
  );

  const renderCancelConfirmation = (appointment) => {
    const isDeleting = String(deletingAppointmentId) === String(appointment.id);

    return (
      <View style={styles.deleteConfirmation}>
        <Text style={styles.deleteConfirmationTitle}>Cancelar atendimento?</Text>
        <Text style={styles.deleteConfirmationText}>
          Ele fica cancelado, sem ocupar o horário, e pode ser restaurado ou apagado depois.
        </Text>
        <View style={styles.deleteConfirmationActions}>
          <TouchableOpacity
            style={styles.deleteConfirmationSecondaryButton}
            onPress={closeDeleteConfirmation}
            disabled={isDeleting}
          >
            <Text style={styles.deleteConfirmationSecondaryText}>Manter</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.deleteConfirmationButton, isDeleting && styles.disabledButton]}
            onPress={() => handleDeleteAppointment(appointment)}
            disabled={isDeleting}
          >
            <Text style={styles.deleteConfirmationButtonText}>
              {isDeleting ? 'Cancelando...' : 'Cancelar atendimento'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderArchiveConfirmation = (appointment) => {
    const isArchiving = String(archivingAppointmentId) === String(appointment.id);

    return (
      <View style={styles.deleteConfirmation}>
        <Text style={styles.deleteConfirmationTitle}>Apagar da agenda?</Text>
        <Text style={styles.deleteConfirmationText}>
          Ele some da agenda para sempre e não poderá ser restaurado pelo app.
        </Text>
        <View style={styles.deleteConfirmationActions}>
          <TouchableOpacity
            style={styles.deleteConfirmationSecondaryButton}
            onPress={closeArchiveConfirmation}
            disabled={isArchiving}
          >
            <Text style={styles.deleteConfirmationSecondaryText}>Manter</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.deleteConfirmationButton, isArchiving && styles.disabledButton]}
            onPress={() => handleArchiveAppointment(appointment)}
            disabled={isArchiving}
          >
            <Text style={styles.deleteConfirmationButtonText}>
              {isArchiving ? 'Apagando...' : 'Apagar da agenda'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderAppointmentActionsPopover = () => {
    const appointment = appointments.find((item) => (
      String(item.id) === String(expandedAppointmentId)
    ));

    if (!appointment || !actionPopoverPosition) {
      return null;
    }

    const isConfirmingDelete = String(deleteConfirmationId) === String(appointment.id);
    const isConfirmingArchive = String(archiveConfirmationId) === String(appointment.id);
    const opensBelow = actionPopoverPosition.placement === 'below';
    const animatedPopoverStyle = {
      opacity: actionMenuAnimation,
      transform: [
        {
          translateX: actionMenuAnimation.interpolate({
            inputRange: [0, 1],
            outputRange: [8, 0],
          }),
        },
        {
          translateY: actionMenuAnimation.interpolate({
            inputRange: [0, 1],
            outputRange: [opensBelow ? -6 : 6, 0],
          }),
        },
        {
          scale: actionMenuAnimation.interpolate({
            inputRange: [0, 1],
            outputRange: [0.94, 1],
          }),
        },
      ],
    };

    return (
      <View style={styles.actionPopoverOverlay}>
        <TouchableOpacity
          style={styles.actionPopoverBackdrop}
          activeOpacity={1}
          onPress={closeAppointmentActions}
          accessibilityRole="button"
          accessibilityLabel="Fechar ações do atendimento"
        />
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.actionPopover,
            {
              left: actionPopoverPosition.left,
              top: actionPopoverPosition.top,
              bottom: actionPopoverPosition.bottom,
              width: actionPopoverPosition.width,
            },
            animatedPopoverStyle,
          ]}
        >
          {isConfirmingArchive
            ? renderArchiveConfirmation(appointment)
            : isConfirmingDelete
              ? renderCancelConfirmation(appointment)
              : renderAppointmentActionList(appointment)}
        </Animated.View>
      </View>
    );
  };

  // Camada inline, nunca `Modal` nativo: empilhar modais quebrou a Agenda no iOS
  // antes (#81) e essa tela ja segue esse padrao no formulario.
  const renderAppointmentDetails = () => {
    const appointment = detailsAppointment;

    if (!appointment) {
      return null;
    }

    const isConfirmingDelete = String(deleteConfirmationId) === String(appointment.id);
    const isConfirmingArchive = String(archiveConfirmationId) === String(appointment.id);
    const total = getAppointmentTotal(appointment);
    const deposit = roundCurrency(Number(appointment.depositAmount || 0));
    const remaining = calculateRemainingAmount(total, deposit);
    const authorLines = getAppointmentAuthorLines(appointment);

    return (
      <View style={styles.detailsOverlay} accessibilityViewIsModal>
        <TouchableOpacity
          style={styles.detailsBackdrop}
          activeOpacity={1}
          onPress={closeAppointmentDetails}
          accessibilityRole="button"
          accessibilityLabel="Fechar detalhes do atendimento"
        />
        <View style={[styles.detailsCard, { paddingBottom: 14 + bottomInset }]}>
          <View style={styles.detailsHandle} />

          <View style={styles.detailsHeader}>
            <View style={styles.detailsHeaderMain}>
              <Text style={styles.detailsTitle} numberOfLines={2}>
                {appointment.clientName || 'Cliente'}
              </Text>
              <Text style={styles.detailsSubtitle} numberOfLines={3}>
                {getAppointmentServiceName(appointment) || 'Serviço'}
              </Text>
            </View>
            <View style={[
              styles.statusBadge,
              { backgroundColor: statusColors[appointment.status] || colors.darkGray },
            ]}>
              <Text style={styles.statusBadgeText}>
                {statusLabels[appointment.status] || appointment.status}
              </Text>
            </View>
          </View>

          <View style={styles.detailsWhen}>
            <Ionicons name="calendar-outline" size={16} color={colors.darkGray} />
            <Text style={styles.detailsWhenText}>
              {formatSectionDate(new Date(appointment.startAt))}
              {'  ·  '}
              {formatTime(appointment.startAt)} - {formatTime(appointment.endAt)}
              {appointment.hasCustomDuration && (
                <Text style={styles.detailsWhenAdjusted}>
                  {'  ·  '}duração ajustada ({appointment.durationMinutes} min)
                </Text>
              )}
            </Text>
          </View>

          {appointment.isHomeService && (
            <View style={styles.detailsWhen}>
              <Ionicons name="car-outline" size={16} color={colors.primary} />
              <Text style={[styles.detailsWhenText, styles.detailsHomeServiceText]}>A domicílio</Text>
            </View>
          )}

          {/* Quem faz cada procedimento de auxiliar e o repasse (#122). */}
          {getAppointmentServices(appointment)
            .filter((service) => service.professionalId)
            .map((service, index) => (
              <View key={`auxiliary-${index}`} style={styles.detailsWhen}>
                <Ionicons name="hand-left-outline" size={16} color={colors.primary} />
                <Text style={styles.detailsWhenText}>
                  {service.serviceName || service.name} com {service.professional?.name || 'auxiliar'}
                  {canSeePayouts && service.payoutAmount !== null && service.payoutAmount !== undefined
                    ? ` · repasse ${formatCurrency(service.payoutAmount)}`
                    : ''}
                </Text>
              </View>
            ))}

          <View style={styles.detailsMoneyRow}>
            <View style={styles.detailsMoneyItem}>
              <Text style={styles.detailsMoneyLabel}>Valor total</Text>
              <Text style={styles.detailsMoneyValue}>{formatCurrency(total)}</Text>
            </View>
            <View style={styles.detailsMoneyItem}>
              <Text style={styles.detailsMoneyLabel}>Sinal</Text>
              <Text style={styles.detailsMoneyValue}>{formatCurrency(deposit)}</Text>
            </View>
            <View style={styles.detailsMoneyItem}>
              <Text style={styles.detailsMoneyLabel}>Falta pagar</Text>
              <Text style={styles.detailsMoneyValue}>{formatCurrency(remaining)}</Text>
            </View>
          </View>
          {Boolean(appointment.discount) && (
            <Text style={styles.detailsDiscountText}>
              Com desconto de {formatDiscountLabel(appointment.discount)}
              {' '}(−{formatCurrency(appointment.discount.amount)}) sobre {formatCurrency(appointment.subtotal ?? appointment.price)}
            </Text>
          )}

          {Boolean(appointment.notes) && (
            <View style={styles.detailsNotes}>
              <Text style={styles.detailsNotesLabel}>Observações</Text>
              <Text style={styles.detailsNotesText}>{appointment.notes}</Text>
            </View>
          )}

          {Boolean(appointment.googleSyncStatus) && (
            <View style={styles.detailsGoogleRow}>
              <GoogleSyncBadge status={appointment.googleSyncStatus} reduceMotion />
              <Text style={styles.detailsGoogleText}>
                {googleSyncDetailLabels[appointment.googleSyncStatus] || ''}
              </Text>
            </View>
          )}

          {authorLines.length > 0 && (
            <View style={styles.detailsAuthorRow}>
              <Ionicons name="person-outline" size={14} color={colors.darkGray} />
              <Text style={styles.detailsAuthorText}>{authorLines.join('  ·  ')}</Text>
            </View>
          )}

          <View style={styles.detailsActions}>
            {isConfirmingArchive
              ? renderArchiveConfirmation(appointment)
              : isConfirmingDelete
                ? renderCancelConfirmation(appointment)
                : renderAppointmentActionList(appointment, { fromDetails: true })}
          </View>

          {!isConfirmingDelete && !isConfirmingArchive && (
            <TouchableOpacity
              style={styles.detailsCloseButton}
              onPress={closeAppointmentDetails}
              accessibilityRole="button"
            >
              <Text style={styles.detailsCloseText}>Fechar</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const renderSectionHeader = ({ section }) => (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionHeaderTitleRow}>
        {section.relativeLabel && (
          <View style={styles.sectionBadge}>
            <Text style={styles.sectionBadgeText}>{section.relativeLabel}</Text>
          </View>
        )}
        <Text style={styles.sectionTitle} numberOfLines={1}>
          {formatSectionDate(section.date)}
        </Text>
      </View>
      <Text style={styles.sectionMeta}>
        {section.activeCount === 1 ? '1 atendimento' : `${section.activeCount} atendimentos`}
      </Text>
    </View>
  );

  const renderAppointmentItem = ({ item }) => {
    if (isDayPlaceholder(item)) {
      return (
        <View style={styles.emptyDayRow}>
          <Text style={styles.emptyDayText}>Nenhum atendimento</Text>
        </View>
      );
    }

    const isExpanded = String(expandedAppointmentId) === String(item.id);
    const isAnimatingStatus = String(statusAnimationAppointmentId) === String(item.id);
    const isCanceled = isCanceledAppointment(item);
    const animatedActionIconStyle = isExpanded ? {
      transform: [
        {
          rotate: actionMenuAnimation.interpolate({
            inputRange: [0, 1],
            outputRange: ['0deg', '90deg'],
          }),
        },
        {
          scale: actionMenuAnimation.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 1.05],
          }),
        },
      ],
    } : undefined;

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => openAppointmentDetails(item)}
        accessibilityRole="button"
        accessibilityLabel={`Detalhes do atendimento de ${item.clientName || 'cliente'} às ${formatTime(item.startAt)}${item.isHomeService ? ', a domicílio' : ''}${isConfirmedAppointment(item) ? ', confirmado pela cliente' : ''}`}
      >
      <Animated.View style={[
        styles.card,
        isCanceled && styles.canceledCard,
        isAnimatingStatus && {
          opacity: statusChangeAnimation.interpolate({
            inputRange: [0, 1],
            outputRange: [0.82, 1],
          }),
          transform: [{
            scale: statusChangeAnimation.interpolate({
              inputRange: [0, 1],
              outputRange: [0.99, 1],
            }),
          }],
        },
      ]}>
        <View style={styles.cardHeaderRow}>
          <Text style={[styles.cardTime, isCanceled && styles.canceledCardText]} numberOfLines={1}>
            {formatTime(item.startAt)} - {formatTime(item.endAt)}
            {item.hasCustomDuration && <Text style={styles.cardTimeAdjusted}> · ajustado</Text>}
          </Text>
          <View style={styles.cardHeaderActions}>
            <View style={[styles.statusBadge, { backgroundColor: statusColors[item.status] || colors.darkGray }]}>
              <Text style={styles.statusBadgeText}>{statusLabels[item.status] || item.status}</Text>
            </View>
            <TouchableOpacity
              ref={(node) => {
                const itemKey = String(item.id);
                if (node) {
                  actionButtonRefs.current[itemKey] = node;
                } else {
                  delete actionButtonRefs.current[itemKey];
                }
              }}
              style={styles.actionTriggerButton}
              hitSlop={{ top: 4, right: 4, bottom: 4, left: 4 }}
              onPress={() => toggleAppointmentActions(item)}
              accessibilityRole="button"
              accessibilityLabel={isExpanded ? 'Fechar ações do atendimento' : 'Abrir ações do atendimento'}
              accessibilityState={{ expanded: isExpanded }}
            >
              <Animated.View style={animatedActionIconStyle}>
                <Ionicons name="ellipsis-horizontal" size={20} color={colors.primary} />
              </Animated.View>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.cardDetailsRow}>
          <View style={styles.cardMainInfo}>
            <View style={styles.cardTitleRow}>
              <Text style={[styles.cardTitle, styles.cardTitleText, isCanceled && styles.canceledCardText]} numberOfLines={2}>
                {item.clientName || 'Cliente'}
              </Text>
              {item.isHomeService && (
                <Ionicons
                  name="car-outline"
                  size={18}
                  color={isCanceled ? colors.darkGray : colors.primary}
                  style={styles.cardHomeServiceIcon}
                />
              )}
            </View>
            <Text style={[styles.cardSubtitle, isCanceled && styles.canceledCardText]} numberOfLines={2}>
              {getAppointmentServiceName(item) || 'Serviço'}
            </Text>
            {isConfirmedAppointment(item) && (
              <View style={styles.confirmedChip}>
                <Ionicons name="checkmark-circle" size={14} color="#167A3B" />
                <Text style={styles.confirmedChipText}>Confirmada</Text>
              </View>
            )}
          </View>
          <GoogleSyncBadge
            status={item.googleSyncStatus}
            reduceMotion={reduceMotionEnabled}
          />
        </View>

      </Animated.View>
      </TouchableOpacity>
    );
  };

  const renderEmptyAgenda = () => (
    <View style={styles.emptyState}>
      <Ionicons name="calendar-clear-outline" size={64} color={colors.lightGray} />
      <Text style={styles.emptyTitle}>Nenhum agendamento no período</Text>
      <Text style={styles.emptySubtitle}>Crie seu primeiro agendamento em poucos toques.</Text>

      {!canSchedule && (
        <View style={styles.emptyActions}>
          <TouchableOpacity
            style={styles.emptyActionButton}
            onPress={() => navigation.navigate('RegisterCustomer')}
          >
            <Text style={styles.emptyActionText}>Cadastrar Cliente</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.emptyActionButton}
            onPress={() => navigation.navigate('RegisterService')}
          >
            <Text style={styles.emptyActionText}>Cadastrar Serviço</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  const renderAgendaFooter = () => (
    <View>
      {isAgendaEmpty && renderEmptyAgenda()}

      {loadMoreState !== 'loading' && (canShowMoreSections || canCollapseSections) && (
        <View style={styles.sectionToggleRow}>
          {canCollapseSections && (
            <TouchableOpacity
              style={styles.sectionToggleButton}
              hitSlop={{ top: 10, right: 16, bottom: 10, left: 16 }}
              onPress={handleCollapseSections}
              accessibilityRole="button"
              accessibilityLabel="Recolher a lista de agendamentos"
            >
              <Ionicons name="chevron-up" size={18} color={colors.darkGray} />
            </TouchableOpacity>
          )}
          {canShowMoreSections && (
            <TouchableOpacity
              style={styles.sectionToggleButton}
              hitSlop={{ top: 10, right: 16, bottom: 10, left: 16 }}
              onPress={handleShowMoreSections}
              accessibilityRole="button"
              accessibilityLabel="Exibir mais agendamentos"
            >
              <Ionicons name="chevron-down" size={18} color={colors.darkGray} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {loadMoreState === 'loading' && (
        <Text style={styles.footerText}>Carregando mais dias...</Text>
      )}
      {loadMoreState === 'error' && (
        <TouchableOpacity style={styles.footerButton} onPress={extendAgendaWindow}>
          <Text style={styles.footerButtonText}>Não deu para carregar. Tentar novamente</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  const renderConflictConfirmation = () => {
    if (!conflictConfirmationVisible) {
      return null;
    }

    return (
      <View style={styles.conflictConfirmationOverlay} accessibilityViewIsModal>
        <TouchableOpacity
          style={styles.conflictConfirmationBackdrop}
          activeOpacity={1}
          onPress={() => setConflictConfirmationVisible(false)}
          disabled={submitting}
          accessibilityRole="button"
          accessibilityLabel="Voltar e ajustar horário"
        />
        <View style={styles.conflictConfirmationCard}>
          <View style={styles.conflictConfirmationIcon}>
            <Ionicons name="alert-circle" size={28} color={colors.warning} />
          </View>
          <Text style={styles.conflictConfirmationTitle}>Conflito de horário</Text>
          <Text style={styles.conflictConfirmationMessage}>
            Já existe outro agendamento nesse horário. Deseja agendar mesmo assim?
          </Text>
          <Text style={styles.conflictConfirmationHint}>
            Você pode voltar para alterar a data ou o horário sem perder o que preencheu.
          </Text>
          <View style={styles.conflictConfirmationActions}>
            <TouchableOpacity
              style={[
                styles.conflictConfirmationAction,
                styles.conflictConfirmationSecondaryAction,
                submitting && styles.disabledButton,
              ]}
              onPress={() => setConflictConfirmationVisible(false)}
              disabled={submitting}
            >
              <Text style={styles.conflictConfirmationSecondaryActionText}>Voltar e ajustar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.conflictConfirmationAction,
                styles.conflictConfirmationPrimaryAction,
                submitting && styles.disabledButton,
              ]}
              onPress={() => handleSaveAppointment(true)}
              disabled={submitting}
            >
              <Text style={styles.conflictConfirmationPrimaryActionText}>
                {submitting ? 'Salvando...' : 'Agendar mesmo assim'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>Carregando agenda...</Text>
      </View>
    );
  }

  return (
    <View ref={screenRef} style={[styles.container, { paddingTop: topPadding }]}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Agenda</Text>
        <View style={styles.headerActions}>
          {showTodayButton && (
            <TouchableOpacity style={styles.todayButton} onPress={handleBackToToday}>
              <Text style={styles.todayButtonText}>Hoje</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.dayButton} onPress={openDayPicker}>
            <Ionicons name="calendar-outline" size={18} color={colors.primary} />
            <Text
              style={styles.dayButtonText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              {formatSectionDate(selectedDate)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <DateTimePickerModal
        visible={showDayPicker}
        value={selectedDate}
        mode="date"
        title="Escolher dia"
        iosDisplay="inline"
        useAppPicker
        markedDates={markedDates}
        onVisibleMonthChange={handleVisibleMonthChange}
        onCancel={() => setShowDayPicker(false)}
        onConfirm={handlePickDate}
      />

      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <View>
            <Text style={styles.summaryLabel}>Atendimentos</Text>
            <Text style={styles.summaryValue}>{windowSummary.appointments}</Text>
          </View>
          <View>
            <Text style={styles.summaryLabel}>Previsto</Text>
            <Text style={styles.summaryValue}>{formatCurrency(windowSummary.forecast)}</Text>
          </View>
          {agendaViewMode === 'lista' && (
            <View>
              <Text style={styles.summaryLabel}>Dias ocupados</Text>
              <Text style={styles.summaryValue}>{windowSummary.busyDays}</Text>
            </View>
          )}
        </View>
        <Text style={styles.summaryPeriod}>{visibleRangeLabel}</Text>
      </View>

      <SectionList
        style={styles.list}
        sections={listSections}
        keyExtractor={(item) => (
          isDayPlaceholder(item) ? `empty-${item.dateKey}` : String(item.id)
        )}
        renderItem={renderAppointmentItem}
        renderSectionHeader={renderSectionHeader}
        stickySectionHeadersEnabled
        extraData={`${expandedAppointmentId}-${statusAnimationAppointmentId}`}
        contentContainerStyle={[
          styles.listContainer,
          // Com o botao do WhatsApp em cima do "+", o ultimo card precisa de
          // mais espaco para nao ficar atras dos dois.
          { paddingBottom: (canConfirmByWhatsApp ? 160 : 96) + bottomInset },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        onScrollBeginDrag={closeAppointmentActions}
        ListFooterComponent={renderAgendaFooter}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={10}
        alwaysBounceVertical
      />

      {canConfirmByWhatsApp && (
        <TouchableOpacity
          style={[styles.whatsAppFab, { bottom: 16 + bottomInset + 56 + 14 }]}
          onPress={openConfirmAppointments}
          accessibilityRole="button"
          accessibilityLabel="Confirmar atendimentos no WhatsApp"
        >
          <Ionicons name="logo-whatsapp" size={28} color={colors.white} />
        </TouchableOpacity>
      )}

      <TouchableOpacity style={[styles.fab, { bottom: 16 + bottomInset }]} onPress={openCreateModal}>
        <Ionicons name="add" size={28} color={colors.white} />
      </TouchableOpacity>

      {renderAppointmentDetails()}

      {renderAppointmentActionsPopover()}

      {modalVisible && (
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { paddingTop: 14 + insets.top, paddingBottom: 14 + bottomInset }]}>
            <ScrollView
              ref={formScrollRef}
              style={styles.modalScroll}
              contentContainerStyle={[
                styles.modalScrollContent,
                androidKeyboardSpace > 0 && { paddingBottom: androidKeyboardSpace },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              onContentSizeChange={keepNotesVisible}
            >
              <Text style={styles.modalTitle}>{isEditing ? 'Editar agendamento' : 'Novo agendamento'}</Text>

              <Text style={styles.fieldLabel}>Cliente</Text>
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={18} color={colors.darkGray} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Buscar cliente"
                  value={clientSearch}
                  onChangeText={setClientSearch}
                  autoCapitalize="words"
                  autoCorrect={false}
                />
                {clientSearch.length > 0 && (
                  <TouchableOpacity onPress={() => setClientSearch('')}>
                    <Ionicons name="close-circle" size={18} color={colors.darkGray} />
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.chipsWrap}>
                {clients.map((client) => {
                  const isActive = Number(form.clientId) === Number(client.id);
                  return (
                    <TouchableOpacity
                      key={client.id}
                      style={[styles.chip, isActive && styles.chipActive]}
                      onPress={() => {
                        setSelectedClientOption(client);
                        setForm((prev) => ({ ...prev, clientId: client.id }));
                      }}
                    >
                      <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                        {client.name} {client.lastName || ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {clientSearchLoading && (
                  <Text style={styles.helperText}>Buscando...</Text>
                )}
                {!clientSearchLoading && !clientSearch.trim() && clients.length === 0 && (
                  <Text style={styles.helperText}>Digite para buscar uma cliente.</Text>
                )}
                {!clientSearchLoading && clientSearch.trim() && clients.length === 0 && (
                  <Text style={styles.helperText}>Nenhum cliente encontrado.</Text>
                )}
              </View>

              <Text style={styles.fieldLabel}>Procedimento</Text>
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={18} color={colors.darkGray} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Buscar procedimento"
                  value={serviceSearch}
                  onChangeText={setServiceSearch}
                  autoCapitalize="words"
                  autoCorrect={false}
                />
                {serviceSearch.length > 0 && (
                  <TouchableOpacity onPress={() => setServiceSearch('')}>
                    <Ionicons name="close-circle" size={18} color={colors.darkGray} />
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.chipsWrap}>
                {searchedServiceOptions.map((service) => {
                  const count = countServiceOccurrences(form.serviceIds, service.id);
                  const isActive = count > 0;
                  return (
                    <TouchableOpacity
                      key={service.id}
                      style={[styles.chip, isActive && styles.chipActive]}
                      onPress={() => {
                        if (!isActive && !canAddServiceOccurrence(form.serviceIds)) {
                          Alert.alert(
                            'Limite de procedimentos',
                            `Dá para colocar até ${MAX_SERVICES_PER_APPOINTMENT} procedimentos em um atendimento.`,
                          );
                          return;
                        }

                        updateSelectedServiceItems((items) => (
                          isActive
                            ? removeAllServiceOccurrences(items, service.id)
                            : addServiceOccurrence(items, service.id, newServiceItem(service.id))
                        ));
                      }}
                    >
                      <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                        {service.name} ({service.estimatedTime} min){count > 1 ? ` · ${count}x` : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {!serviceSearch.trim() && selectedServices.length === 0 && (
                  <Text style={styles.helperText}>Digite para buscar um procedimento.</Text>
                )}
                {serviceSearch.trim() && searchedServiceOptions.length === 0 && (
                  <Text style={styles.helperText}>Nenhum procedimento encontrado.</Text>
                )}
              </View>
              {selectedServiceGroups.length > 0 && (
                <View style={styles.selectedServicesList}>
                  <Text style={styles.selectedServicesTitle}>No atendimento</Text>
                  {selectedServiceGroups.map((group) => {
                    const canAddMore = canAddServiceOccurrence(form.serviceIds);
                    const isLast = group.count === 1;

                    const occurrences = serviceItems
                      .map((item, index) => ({ item, index }))
                      .filter(({ item }) => Number(item.serviceId) === group.id);

                    return (
                      <View key={group.id} style={styles.selectedServiceGroup}>
                      <View style={styles.selectedServiceRow}>
                        <View style={styles.selectedServiceInfo}>
                          <Text style={styles.selectedServiceName} numberOfLines={2}>{group.name}</Text>
                          <Text style={styles.selectedServiceDetail}>
                            {formatCurrency(group.price)} · {group.estimatedTime} min
                          </Text>
                        </View>
                        <View style={styles.stepper}>
                          <TouchableOpacity
                            style={styles.stepperButton}
                            onPress={() => updateSelectedServiceItems((items) => (
                              removeServiceOccurrence(items, group.id)
                            ))}
                            accessibilityRole="button"
                            accessibilityLabel={isLast ? `Tirar ${group.name}` : `Tirar uma vez ${group.name}`}
                          >
                            <Ionicons
                              name={isLast ? 'trash-outline' : 'remove'}
                              size={20}
                              color={isLast ? colors.error : colors.primary}
                            />
                          </TouchableOpacity>
                          <Text
                            style={styles.stepperValue}
                            accessibilityLabel={`${group.count} vez(es)`}
                          >
                            {group.count}
                          </Text>
                          <TouchableOpacity
                            style={[styles.stepperButton, !canAddMore && styles.stepperButtonDisabled]}
                            onPress={() => updateSelectedServiceItems((items) => (
                              addServiceOccurrence(items, group.id, newServiceItem(group.id))
                            ))}
                            disabled={!canAddMore}
                            accessibilityRole="button"
                            accessibilityLabel={`Repetir ${group.name}`}
                          >
                            <Ionicons name="add" size={20} color={colors.primary} />
                          </TouchableOpacity>
                        </View>
                      </View>
                      {showServiceAssignments && occurrences.map(({ item, index }, position) => {
                        const assignedName = item.professionalId
                          ? professionalNameById.get(Number(item.professionalId)) || 'Auxiliar'
                          : null;
                        const isRemovedProfessional = item.professionalId
                          && !professionals.some((professional) => Number(professional.id) === Number(item.professionalId));
                        const options = [
                          { id: null, name: ownerOptionLabel },
                          ...professionals,
                          ...(isRemovedProfessional ? [{ id: item.professionalId, name: assignedName }] : []),
                        ];

                        return (
                          <View key={`assignment-${index}`} style={styles.assignmentBlock}>
                            <Text style={styles.assignmentLabel}>
                              {group.count > 1 ? `${position + 1}ª · Quem faz` : 'Quem faz'}
                            </Text>
                            <View style={styles.assignmentChips} accessibilityRole="radiogroup">
                              {options.map((option) => {
                                const isSelected = Number(option.id || 0) === Number(item.professionalId || 0);

                                return (
                                  <TouchableOpacity
                                    key={option.id ?? 'owner'}
                                    style={[styles.assignmentChip, isSelected && styles.assignmentChipActive]}
                                    onPress={() => {
                                      if (isSelected) {
                                        return;
                                      }

                                      updateServiceAssignment(index, option.id
                                        ? {
                                          professionalId: option.id,
                                          payoutAmount: getSuggestedPayout(option, item.serviceId),
                                        }
                                        : { professionalId: null, payoutAmount: null });
                                    }}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: isSelected }}
                                    accessibilityLabel={`${group.name}: ${option.name} faz`}
                                  >
                                    <Text style={[styles.assignmentChipText, isSelected && styles.assignmentChipTextActive]}>
                                      {option.name}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                            {item.professionalId && canSeePayouts ? (
                              <View style={styles.payoutBlock}>
                                <Text style={styles.payoutLabel}>Repasse para {assignedName}</Text>
                                <PayoutInput
                                  key={`payout-${index}-${item.professionalId}`}
                                  value={item.payoutAmount}
                                  onChangeValue={(value) => updateServiceAssignment(index, { payoutAmount: value })}
                                  accessibilityLabel={`Repasse para ${assignedName} em ${group.name}`}
                                />
                                {item.payoutAmount === null && (
                                  <Text style={styles.payoutHint}>
                                    Primeira vez com {assignedName} neste procedimento: digite quanto repassar.
                                  </Text>
                                )}
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                      </View>
                    );
                  })}
                </View>
              )}
              {selectedServices.length > 0 && (
                <View style={styles.selectionSummaryRow}>
                  <Text style={styles.selectionSummary}>{selectedServices.length} serviço(s) - </Text>
                  {isDurationAdjustable ? (
                    <TouchableOpacity
                      style={styles.durationToggle}
                      onPress={toggleDurationEditor}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: durationEditorOpen }}
                      accessibilityLabel={`Duração de ${effectiveDuration} minutos${hasCustomDuration ? ', ajustada' : ''}. Toque para ajustar`}
                    >
                      <Text style={[styles.selectionSummary, styles.durationToggleText]}>
                        {effectiveDuration} min{hasCustomDuration ? ' · ajustado' : ''}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={styles.selectionSummary}>
                      {effectiveDuration} min{hasCustomDuration ? ' · ajustado' : ''}
                    </Text>
                  )}
                  <Text style={styles.selectionSummary}> - {formatCurrency(selectedServicesTotal.price)}</Text>
                </View>
              )}
              {selectedServices.length > 0 && isDurationAdjustable && durationEditorOpen && (
                <DurationEditor
                  value={effectiveDuration}
                  defaultMinutes={selectedServicesTotal.estimatedTime}
                  startAt={form.startAt}
                  formatTime={formatTime}
                  onChange={handleDurationChange}
                  showRuler={accountSettings.durationRulerEnabled}
                />
              )}
              {canSeePayouts && payoutTotal > 0 && (
                <View style={styles.payoutSummary}>
                  <Text style={styles.payoutSummaryText}>
                    Repasse às auxiliares: {formatCurrency(payoutTotal)}
                  </Text>
                  <Text style={styles.payoutSummaryText}>
                    {ownerOptionLabel === 'Você' ? 'Fica com você' : 'Fica com a dona'}: {formatCurrency(discountedTotal - payoutTotal)}
                  </Text>
                  {/* Avisa sem bloquear (decisao de 2026-12-03): o desconto sai
                      so da parte da dona e pode deixar a conta no negativo. */}
                  {payoutTotal > discountedTotal && (
                    <Text style={styles.payoutWarning}>
                      Os repasses passam do valor do atendimento. Confira o desconto e os valores.
                    </Text>
                  )}
                </View>
              )}
              {showCatalogPriceUpdate && (
                <View style={styles.priceUpdateRow}>
                  <Text style={styles.priceUpdateText}>
                    {refreshPrices
                      ? `Usando o preço de hoje (${formatCurrency(catalogTotal.price)})`
                      : `Preço de hoje: ${formatCurrency(catalogTotal.price)}`}
                  </Text>
                  <TouchableOpacity
                    style={styles.priceUpdateAction}
                    onPress={() => setRefreshPrices((previous) => !previous)}
                    accessibilityRole="button"
                    accessibilityLabel={refreshPrices
                      ? 'Manter o preço combinado no agendamento'
                      : 'Atualizar para o preço de hoje'}
                  >
                    <Text style={styles.priceUpdateActionText}>
                      {refreshPrices ? 'manter o combinado' : 'atualizar'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
              {selectedServices.length > 0 && isDiscountAvailable && (
                discountEditorOpen ? (
                  <DiscountEditor
                    discount={form.discount}
                    subtotal={selectedServicesTotal.price}
                    onChange={handleDiscountChange}
                    onRemove={removeDiscount}
                  />
                ) : (
                  <TouchableOpacity
                    style={styles.discountToggle}
                    onPress={openDiscountEditor}
                    accessibilityRole="button"
                    accessibilityLabel={form.discount
                      ? `Desconto de ${formatDiscountLabel(form.discount)}. Toque para alterar`
                      : 'Adicionar desconto'}
                  >
                    <Text style={styles.discountToggleText}>
                      {form.discount
                        ? `Desconto ${formatDiscountLabel(form.discount)} (−${formatCurrency(discountAmount)}) · total ${formatCurrency(discountedTotal)}`
                        : '+ desconto'}
                    </Text>
                  </TouchableOpacity>
                )
              )}
              {selectedServices.length > 0 && !discountEditorOpen && Boolean(discountError) && (
                <Text style={styles.discountErrorText}>{discountError}</Text>
              )}

              <Text style={styles.fieldLabel}>Sinal</Text>
              <View style={styles.depositCompact}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.depositOptions}
                >
                  {DEPOSIT_PERCENT_OPTIONS.map((percent) => {
                    const isActive = form.depositPercent !== null && Number(form.depositPercent) === percent;

                    return (
                      <TouchableOpacity
                        key={percent}
                        style={[styles.depositOption, isActive && styles.depositOptionActive]}
                        onPress={() => handleDepositPercentPress(percent)}
                      >
                        <Text style={[styles.depositOptionText, isActive && styles.depositOptionTextActive]}>
                          {percent}%
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <View style={styles.depositInputRow}>
                  <Text style={styles.depositInputPrefix}>R$</Text>
                  <TextInput
                    style={styles.depositInput}
                    {...depositInput}
                    keyboardType="decimal-pad"
                    placeholder="0,00"
                    autoCorrect={false}
                    autoComplete="off"
                    importantForAutofill="no"
                    accessibilityLabel="Valor do sinal em reais"
                  />
                </View>
                <View style={styles.depositSummaryGrid}>
                  <View style={styles.depositSummaryItem}>
                    <Text style={styles.depositSummaryLabel}>Valor total</Text>
                    <Text style={styles.depositSummaryValue}>{formatCurrency(discountedTotal)}</Text>
                  </View>
                  <View style={styles.depositSummaryItem}>
                    <Text style={styles.depositSummaryLabel}>Valor do sinal</Text>
                    <Text style={styles.depositSummaryValue}>{formatCurrency(selectedDepositAmount)}</Text>
                  </View>
                  <View style={styles.depositSummaryItem}>
                    <Text style={styles.depositSummaryLabel}>Falta pagar</Text>
                    <Text style={styles.depositSummaryValue}>{formatCurrency(selectedRemainingAmount)}</Text>
                  </View>
                </View>
              </View>

              <Text style={styles.fieldLabel}>Data e horário</Text>
              <View style={styles.dateTimeRow}>
                <TouchableOpacity style={styles.dateTimeButton} onPress={() => openStartPicker('date')}>
                  <View style={styles.dateTimeButtonHeader}>
                    <Ionicons name="calendar-outline" size={16} color={colors.primary} />
                    <Text style={styles.dateTimeButtonLabel}>Data</Text>
                  </View>
                  <Text style={styles.dateTimeButtonValue}>{formatShortDate(form.startAt)}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.dateTimeButton} onPress={() => openStartPicker('time')}>
                  <View style={styles.dateTimeButtonHeader}>
                    <Ionicons name="time-outline" size={16} color={colors.primary} />
                    <Text style={styles.dateTimeButtonLabel}>Horário</Text>
                  </View>
                  <Text style={styles.dateTimeButtonValue}>{formatTime(form.startAt)}</Text>
                </TouchableOpacity>
              </View>

              {isHomeServiceAvailable && (
                <View style={styles.homeServiceRow}>
                  <Ionicons name="car-outline" size={20} color={colors.primary} />
                  <Text style={styles.homeServiceLabel}>Atendimento a domicílio</Text>
                  <Switch
                    value={form.isHomeService}
                    onValueChange={(value) => setForm((prev) => ({ ...prev, isHomeService: value }))}
                    trackColor={{ false: colors.lightGray, true: colors.primary }}
                    thumbColor={colors.white}
                    ios_backgroundColor={colors.lightGray}
                    accessibilityLabel="Atendimento a domicílio"
                  />
                </View>
              )}

              <Text style={styles.fieldLabel}>Observações (opcional)</Text>
              <TextInput
                style={[styles.input, styles.notesInput]}
                placeholder="Observações rápidas"
                multiline
                value={form.notes}
                onChangeText={(value) => setForm((prev) => ({ ...prev, notes: value }))}
                onFocus={() => {
                  notesFocusedRef.current = true;
                  keepNotesVisible();
                }}
                onBlur={() => {
                  notesFocusedRef.current = false;
                }}
              />

              <View style={styles.modalButtonsRow}>
                <TouchableOpacity
                  style={[
                    styles.modalButton,
                    styles.secondaryButton,
                    submitting && styles.disabledButton,
                  ]}
                  onPress={closeModal}
                  disabled={submitting}
                >
                  <Text style={[styles.modalButtonText, styles.secondaryButtonText]}>Fechar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.primaryButton, submitting && styles.disabledButton]}
                  onPress={() => handleSaveAppointment()}
                  disabled={submitting}
                >
                  <Text style={styles.modalButtonText}>{submitting ? 'Salvando...' : 'Confirmar'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>

            {renderConflictConfirmation()}
          </View>

          <DateTimePickerModal
            visible={showStartPicker}
            value={form.startAt}
            mode={startPickerMode}
            title={startPickerMode === 'date' ? 'Data do agendamento' : 'Horário do agendamento'}
            iosDisplay={startPickerMode === 'date' ? 'inline' : 'spinner'}
            minuteInterval={5}
            useAppPicker
            inlineSheet
            onCancel={handleStartPickerCancel}
            onConfirm={handleStartPickerConfirm}
          />

        </View>
      )}

    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 16,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  loadingText: {
    fontSize: 16,
    color: colors.darkGray,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // Com outro dia escolhido, o "Hoje" e a data longa encostavam no titulo.
    gap: 12,
    marginBottom: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.text,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  todayButton: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  todayButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  dayButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
    flexShrink: 1,
  },
  dayButtonText: {
    color: colors.text,
    textTransform: 'capitalize',
    fontSize: 13,
    flexShrink: 1,
  },
  summaryCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  summaryPeriod: {
    marginTop: 10,
    color: colors.darkGray,
    fontSize: 11,
  },
  sectionHeader: {
    // Precisa ser opaco: o cabecalho fica grudado no topo enquanto a lista rola.
    backgroundColor: colors.background,
    paddingTop: 6,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionHeaderTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  sectionBadge: {
    backgroundColor: colors.primary,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sectionBadgeText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  sectionTitle: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  sectionMeta: {
    color: colors.darkGray,
    fontSize: 11,
    flexShrink: 0,
  },
  emptyDayRow: {
    paddingVertical: 10,
    paddingHorizontal: 11,
    marginBottom: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.inputBackground,
  },
  emptyDayText: {
    color: colors.darkGray,
    fontSize: 13,
  },
  // Deliberadamente discretas: so as setinhas, sem borda, fundo ou texto.
  sectionToggleRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 20,
  },
  sectionToggleButton: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    opacity: 0.65,
  },
  footerText: {
    marginTop: 8,
    textAlign: 'center',
    color: colors.darkGray,
    fontSize: 12,
  },
  footerButton: {
    marginTop: 8,
    alignSelf: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  footerButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  summaryLabel: {
    color: colors.darkGray,
    fontSize: 12,
    marginBottom: 4,
  },
  summaryValue: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  listContainer: {
    paddingBottom: 120,
  },
  list: {
    flex: 1,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 11,
    paddingVertical: 10,
    marginBottom: 9,
  },
  canceledCard: {
    backgroundColor: colors.inputBackground,
    borderStyle: 'dashed',
  },
  canceledCardText: {
    color: colors.darkGray,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 3,
  },
  cardHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  cardTime: {
    flex: 1,
    marginRight: 4,
    color: colors.text,
    fontWeight: '700',
    fontSize: 15,
  },
  cardTimeAdjusted: {
    color: colors.darkGray,
    fontWeight: '400',
    fontSize: 12,
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  statusBadgeText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  actionTriggerButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.transparent,
  },
  cardDetailsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardMainInfo: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    fontSize: 15,
    color: colors.text,
    fontWeight: '700',
    lineHeight: 19,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTitleText: {
    flexShrink: 1,
  },
  cardHomeServiceIcon: {
    flexShrink: 0,
  },
  cardSubtitle: {
    color: colors.darkGray,
    marginTop: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  confirmedChip: {
    marginTop: 4,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  confirmedChipText: {
    color: '#167A3B',
    fontSize: 12,
    fontWeight: '700',
  },
  detailsOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 16,
    elevation: 16,
  },
  detailsBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  detailsCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 10,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 18,
  },
  detailsHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.border,
    marginBottom: 14,
  },
  detailsHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  detailsHeaderMain: {
    flex: 1,
    minWidth: 0,
  },
  detailsTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
  },
  detailsSubtitle: {
    marginTop: 3,
    color: colors.darkGray,
    fontSize: 14,
    lineHeight: 19,
  },
  detailsWhen: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  detailsWhenText: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 13,
    textTransform: 'capitalize',
  },
  // O dia da semana vem capitalizado; o aviso de duracao nao.
  detailsWhenAdjusted: {
    color: colors.darkGray,
    textTransform: 'none',
  },
  // A data do detalhe usa capitalize; o aviso de domicilio fica como escrito.
  detailsHomeServiceText: {
    textTransform: 'none',
  },
  detailsDiscountText: {
    marginTop: 8,
    color: colors.darkGray,
    fontSize: 12,
  },
  detailsMoneyRow: {
    marginTop: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.inputBackground,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  detailsMoneyItem: {
    flexShrink: 1,
  },
  detailsMoneyLabel: {
    color: colors.darkGray,
    fontSize: 11,
    marginBottom: 3,
  },
  detailsMoneyValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  detailsNotes: {
    marginTop: 14,
  },
  detailsNotesLabel: {
    color: colors.darkGray,
    fontSize: 11,
    marginBottom: 4,
  },
  detailsNotesText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  detailsGoogleRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailsGoogleText: {
    flexShrink: 1,
    color: colors.darkGray,
    fontSize: 12,
  },
  detailsAuthorRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailsAuthorText: {
    flexShrink: 1,
    color: colors.darkGray,
    fontSize: 12,
  },
  detailsActions: {
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 6,
  },
  detailsCloseButton: {
    marginTop: 10,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
  },
  detailsCloseText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  actionPopoverOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 18,
    elevation: 18,
  },
  actionPopoverBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },
  actionPopover: {
    position: 'absolute',
    padding: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 20,
  },
  actionMenuItem: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 4,
    borderRadius: 10,
  },
  actionMenuText: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  destructiveActionText: {
    color: colors.error,
  },
  deleteConfirmation: {
    paddingTop: 8,
  },
  deleteConfirmationTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  deleteConfirmationText: {
    marginTop: 5,
    color: colors.darkGray,
    fontSize: 13,
    lineHeight: 18,
  },
  deleteConfirmationActions: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 8,
  },
  deleteConfirmationSecondaryButton: {
    flex: 1,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  deleteConfirmationSecondaryText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  deleteConfirmationButton: {
    flex: 1.4,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: colors.error,
  },
  deleteConfirmationButtonText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyState: {
    alignItems: 'center',
    paddingTop: 60,
  },
  emptyTitle: {
    marginTop: 16,
    fontSize: 18,
    color: colors.text,
    fontWeight: '700',
  },
  emptySubtitle: {
    marginTop: 6,
    color: colors.darkGray,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  emptyActions: {
    marginTop: 18,
    width: '100%',
    gap: 10,
  },
  emptyActionButton: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 10,
    padding: 12,
  },
  emptyActionText: {
    textAlign: 'center',
    color: colors.primary,
    fontWeight: '700',
  },
  fab: {
    position: 'absolute',
    right: 22,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    elevation: 3,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  // Confirmacao pelo WhatsApp (#159): redondo, com o logo e o verde do
  // WhatsApp, centralizado em cima do "+". O logo dispensa texto, e o leitor
  // de tela le o rotulo.
  whatsAppFab: {
    position: 'absolute',
    right: 26,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#25D366',
    elevation: 3,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  modalOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.white,
    overflow: 'hidden',
    zIndex: 20,
    elevation: 20,
  },
  modalContent: {
    flex: 1,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
  },
  modalScroll: {
    flex: 1,
  },
  modalScrollContent: {
    flexGrow: 1,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 6,
    marginTop: 7,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: colors.white,
    marginBottom: 6,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: 8,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: colors.white,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    color: colors.text,
  },
  chipTextActive: {
    color: colors.white,
    fontWeight: '700',
  },
  selectionSummary: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  // Lista "No atendimento" (#148): uma linha por procedimento com − e +, no
  // padrao de carrinho que a usuaria ja conhece. Botoes de 44pt.
  selectedServicesList: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 2,
  },
  selectedServicesTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.darkGray,
    marginBottom: 2,
  },
  selectedServiceGroup: {
    paddingBottom: 4,
  },
  selectedServiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  // "Quem faz" de cada ocorrencia (#122): so aparece com auxiliar cadastrada.
  assignmentBlock: {
    marginBottom: 8,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(165, 133, 102, 0.35)',
  },
  assignmentLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.darkGray,
    marginBottom: 4,
  },
  assignmentChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  assignmentChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  assignmentChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  assignmentChipText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  assignmentChipTextActive: {
    color: colors.white,
    fontWeight: '700',
  },
  payoutBlock: {
    marginTop: 8,
    gap: 4,
  },
  payoutLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  payoutHint: {
    fontSize: 12,
    color: colors.darkGray,
  },
  payoutSummary: {
    marginTop: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(165, 133, 102, 0.1)',
    gap: 2,
  },
  payoutSummaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  payoutWarning: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
    color: colors.error,
  },
  selectedServiceInfo: {
    flex: 1,
  },
  selectedServiceName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  selectedServiceDetail: {
    marginTop: 2,
    fontSize: 12,
    color: colors.darkGray,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(165, 133, 102, 0.12)',
  },
  stepperButtonDisabled: {
    opacity: 0.35,
  },
  stepperValue: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  selectionSummaryRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  durationToggle: {
    paddingVertical: 2,
  },
  durationToggleText: {
    textDecorationLine: 'underline',
  },
  discountToggle: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 4,
  },
  discountToggleText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  discountErrorText: {
    marginTop: 4,
    color: colors.error,
    fontSize: 12,
  },
  priceUpdateRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  priceUpdateText: {
    color: colors.darkGray,
    fontSize: 12,
  },
  priceUpdateAction: {
    marginLeft: 6,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  priceUpdateActionText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  depositCompact: {
    marginBottom: 2,
  },
  depositOptions: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 2,
  },
  depositOption: {
    minWidth: 48,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 9,
    backgroundColor: colors.white,
  },
  depositOptionActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  depositOptionText: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '700',
  },
  depositOptionTextActive: {
    color: colors.white,
  },
  depositInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    marginTop: 8,
    paddingHorizontal: 10,
    backgroundColor: colors.white,
    minHeight: 42,
  },
  depositInputPrefix: {
    color: colors.darkGray,
    fontSize: 13,
    fontWeight: '700',
    marginRight: 8,
  },
  depositInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    paddingVertical: 8,
  },
  depositSummaryGrid: {
    marginTop: 8,
    gap: 4,
  },
  depositSummaryItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  depositSummaryLabel: {
    color: colors.darkGray,
    fontSize: 12,
  },
  depositSummaryValue: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  dateTimeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  homeServiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  homeServiceLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  dateTimeButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 11,
    backgroundColor: colors.white,
    minHeight: 62,
    justifyContent: 'center',
  },
  dateTimeButtonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  dateTimeButtonLabel: {
    color: colors.darkGray,
    fontSize: 11,
    fontWeight: '700',
  },
  dateTimeButtonValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    backgroundColor: colors.white,
    color: colors.text,
  },
  // Com teto de altura, texto longo rola dentro do campo e o cursor nao some
  // atras do teclado (#149).
  notesInput: {
    minHeight: 64,
    maxHeight: 160,
    textAlignVertical: 'top',
  },
  helperText: {
    color: colors.darkGray,
    fontSize: 12,
  },
  conflictConfirmationOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    backgroundColor: colors.overlay,
    zIndex: 30,
    elevation: 30,
  },
  conflictConfirmationBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  conflictConfirmationCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    padding: 22,
    backgroundColor: colors.white,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 12,
  },
  conflictConfirmationIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inputBackground,
    marginBottom: 14,
  },
  conflictConfirmationTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
  },
  conflictConfirmationMessage: {
    marginTop: 8,
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },
  conflictConfirmationHint: {
    marginTop: 8,
    color: colors.darkGray,
    fontSize: 13,
    lineHeight: 18,
  },
  conflictConfirmationActions: {
    marginTop: 20,
    gap: 10,
  },
  conflictConfirmationAction: {
    minHeight: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  conflictConfirmationSecondaryAction: {
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
  },
  conflictConfirmationPrimaryAction: {
    backgroundColor: colors.primary,
  },
  conflictConfirmationSecondaryActionText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  conflictConfirmationPrimaryActionText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    marginBottom: 4,
  },
  modalButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryButton: {
    backgroundColor: colors.primary,
  },
  secondaryButton: {
    backgroundColor: colors.lightGray,
  },
  modalButtonText: {
    color: colors.white,
    fontWeight: '700',
  },
  secondaryButtonText: {
    color: colors.text,
  },
  disabledButton: {
    opacity: 0.6,
  },
});

export default AgendaScreen;
