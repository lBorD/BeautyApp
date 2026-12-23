import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import colors from '../../constants/colors';
import useAccountSettings from '../../hooks/useAccountSettings';
import useScreenTopPadding from '../../hooks/useScreenTopPadding';
import { publishAppointmentUpdate } from '../../services/appointmentEvents';
import { isSessionExpiredError } from '../../services/sessionManager';
import {
  listAppointments,
  updateAppointmentConfirmation,
} from '../../services/private/appointmentAPI';
import {
  addLocalDays,
  endOfLocalDay,
  getLocalDateKey,
  startOfLocalDay,
} from './agendaWindow';
import {
  buildConfirmationWhatsAppUrl,
  fillConfirmationMessage,
  formatConfirmationTime,
  formatDayMonth,
  formatServiceList,
  getConfirmationServiceNames,
  getConfirmationStatus,
  getUndoConfirmationState,
  getWeekdayName,
  hasWhatsAppPhone,
  pickTemplateForAppointment,
  resolveConfirmationTemplates,
  selectConfirmableAppointments,
  summarizeConfirmations,
} from './whatsappConfirmation';

// Tons escuros o bastante para o texto branco passar de 4,5:1 (WCAG AA). O
// verde do WhatsApp (#1FA855) e o `colors.success` ficavam perto de 3:1.
const CONFIRM_GREEN = '#167A3B';

const STATUS_LABELS = {
  not_sent: 'Não enviada',
  sent: 'Enviada',
  confirmed: 'Confirmada',
};

const STATUS_COLORS = {
  not_sent: '#666666',
  sent: '#0958d9',
  confirmed: CONFIRM_GREEN,
};

// 'AAAA-MM-DD' da Agenda vira o dia local; sem parametro, abre em amanha.
const parseDateKey = (dateKey) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));

  if (!match) {
    return null;
  }

  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

const getDayLabel = (day, today) => {
  const dayKey = getLocalDateKey(day);
  const base = `${getWeekdayName(day)}, ${formatDayMonth(day)}`;

  if (dayKey === getLocalDateKey(today)) {
    return `Hoje · ${base}`;
  }

  if (dayKey === getLocalDateKey(addLocalDays(today, 1))) {
    return `Amanhã · ${base}`;
  }

  return capitalize(base);
};

const getErrorMessage = (error, fallback) => (
  error?.response?.data?.error || error?.response?.data?.message || fallback
);

// Confirmacao do proximo dia pelo WhatsApp (#159). Uma linha por atendimento
// agendado e um botao principal por vez: Enviar no WhatsApp -> Confirmou.
const ConfirmAppointmentsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const topPadding = useScreenTopPadding();
  const settings = useAccountSettings();
  // Varias mensagens: a marcada para domicilio (se ela tiver uma) sai sozinha
  // no atendimento a domicilio, a padrao no resto, e ela troca na hora se
  // quiser (fica so nesta tela).
  const templates = resolveConfirmationTemplates(settings);
  const [chosenTemplateIds, setChosenTemplateIds] = useState({});
  // `appointment` fica guardado ao fechar: o painel some com o fade sem
  // trocar o titulo para "a cliente" no meio da animacao.
  const [templatePicker, setTemplatePicker] = useState({ visible: false, appointment: null });
  const templatePickerFor = templatePicker.appointment;
  const openTemplatePicker = (appointment) => setTemplatePicker({ visible: true, appointment });
  const closeTemplatePicker = () => setTemplatePicker((current) => ({ ...current, visible: false }));

  const getTemplateFor = (appointment) => (
    templates.find((item) => item.id === chosenTemplateIds[appointment.id])
    || pickTemplateForAppointment(templates, appointment)
  );

  // "Hoje" congelado na abertura, como na Agenda.
  const todayRef = useRef(startOfLocalDay(new Date()));
  const [day, setDay] = useState(() => (
    parseDateKey(route.params?.dateKey) || addLocalDays(todayRef.current, 1)
  ));
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const requestIdRef = useRef(0);

  const loadDay = useCallback(async (targetDay, { pullToRefresh = false } = {}) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    if (pullToRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const data = await listAppointments({
        from: startOfLocalDay(targetDay).toISOString(),
        to: endOfLocalDay(targetDay).toISOString(),
      });

      // Ela trocou de dia no meio do caminho: a resposta e do dia anterior.
      if (requestId !== requestIdRef.current) {
        return;
      }

      setAppointments(selectConfirmableAppointments(data, targetDay));
    } catch (error) {
      if (requestId !== requestIdRef.current) {
        return;
      }

      if (!isSessionExpiredError(error)) {
        console.error('Erro ao carregar atendimentos para confirmar:', error.response?.data || error.message);
        // Sem limpar, a lista do dia anterior ficaria na tela com o dia novo.
        setAppointments([]);
        setLoadError('Não foi possível carregar os atendimentos.');
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadDay(day);
  }, [day, loadDay]);

  // Enquanto o dia novo carrega, a lista (e o resumo) do dia anterior somem.
  const visibleAppointments = loading && !refreshing ? [] : appointments;
  const summary = useMemo(() => summarizeConfirmations(visibleAppointments), [visibleAppointments]);
  const isSaving = busyId !== null;
  const canGoToPreviousDay = !isSaving && getLocalDateKey(day) > getLocalDateKey(todayRef.current);

  const replaceAppointment = (updated) => {
    setAppointments((previous) => previous.map((item) => (
      String(item.id) === String(updated.id) ? updated : item
    )));
    publishAppointmentUpdate(updated);
  };

  const changeConfirmation = async (appointment, state) => {
    setBusyId(appointment.id);

    try {
      const updated = await updateAppointmentConfirmation(appointment.id, state);
      replaceAppointment(updated);
      return updated;
    } catch (error) {
      if (!isSessionExpiredError(error)) {
        Alert.alert('Erro', getErrorMessage(error, 'Não foi possível salvar agora. Tente novamente.'));
      }
      return null;
    } finally {
      setBusyId(null);
    }
  };

  // Marca como enviada antes de abrir o WhatsApp: com o app em segundo plano,
  // a gravacao poderia ficar presa ate ela voltar.
  const handleSend = async (appointment) => {
    const message = fillConfirmationMessage(getTemplateFor(appointment)?.text, appointment);
    const url = buildConfirmationWhatsAppUrl(appointment.clientPhone, message);

    if (!url) {
      return;
    }

    const previousState = getConfirmationStatus(appointment);
    const updated = await changeConfirmation(appointment, 'sent');

    if (!updated) {
      return;
    }

    try {
      await Linking.openURL(url);
    } catch (error) {
      console.error('Erro ao abrir o WhatsApp:', error.message);
      // Nada saiu: volta para "nao enviada". Num "Enviar de novo", a primeira
      // mensagem ja tinha saido, entao continua "enviada".
      if (previousState === 'not_sent') {
        await changeConfirmation(updated, 'not_sent');
      }
      Alert.alert('WhatsApp', 'Não foi possível abrir o WhatsApp neste aparelho.');
    }
  };

  // Volta ate as abas (o `navigate` do React Navigation 7 empilharia outra
  // copia delas) e abre a edicao da cliente na aba Clientes.
  const handleFixPhone = (appointment) => {
    navigation.popTo('Main', {
      screen: 'Clientes',
      params: { editClientId: appointment.clientId },
    });
  };

  const renderActions = (appointment) => {
    const status = getConfirmationStatus(appointment);
    const isBusy = busyId === appointment.id;
    // Uma leitura antiga que chegasse depois da gravacao voltaria a linha
    // para a situacao de antes: atualizar e gravar nao acontecem juntos.
    const disabled = isSaving || refreshing;
    const hasPhone = hasWhatsAppPhone(appointment.clientPhone);

    if (isBusy) {
      return (
        <View style={styles.busyRow}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      );
    }

    if (status === 'confirmed') {
      return (
        <View style={styles.secondaryRow}>
          <TouchableOpacity
            style={styles.linkButton}
            onPress={() => changeConfirmation(appointment, getUndoConfirmationState(appointment))}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`Desfazer a confirmação de ${appointment.clientName || 'cliente'}`}
          >
            <Text style={styles.linkButtonText}>Desfazer</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (status === 'sent') {
      return (
        <>
          <TouchableOpacity
            style={[styles.primaryButton, styles.confirmButton]}
            onPress={() => changeConfirmation(appointment, 'confirmed')}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`${appointment.clientName || 'A cliente'} confirmou`}
          >
            <Ionicons name="checkmark-circle" size={20} color={colors.white} />
            <Text style={styles.primaryButtonText}>Confirmou</Text>
          </TouchableOpacity>
          <View style={styles.secondaryRow}>
            {hasPhone && (
              <TouchableOpacity
                style={styles.linkButton}
                onPress={() => handleSend(appointment)}
                disabled={disabled}
                accessibilityRole="button"
              >
                <Text style={styles.linkButtonText}>Enviar de novo</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.linkButton}
              onPress={() => changeConfirmation(appointment, getUndoConfirmationState(appointment))}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`Desfazer o envio para ${appointment.clientName || 'cliente'}`}
            >
              <Text style={styles.linkButtonText}>Desfazer</Text>
            </TouchableOpacity>
          </View>
        </>
      );
    }

    if (!hasPhone) {
      return (
        <>
          <View style={styles.noPhoneRow}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
            <Text style={styles.noPhoneText}>Sem WhatsApp no cadastro</Text>
          </View>
          <TouchableOpacity
            style={[styles.primaryButton, styles.fixButton]}
            onPress={() => handleFixPhone(appointment)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`Corrigir o telefone de ${appointment.clientName || 'cliente'}`}
          >
            <Ionicons name="create-outline" size={20} color={colors.primary} />
            <Text style={styles.fixButtonText}>Corrigir telefone</Text>
          </TouchableOpacity>
          <View style={styles.secondaryRow}>
            <TouchableOpacity
              style={styles.linkButton}
              onPress={() => changeConfirmation(appointment, 'confirmed')}
              disabled={disabled}
              accessibilityRole="button"
            >
              <Text style={styles.linkButtonText}>Já confirmou por outro meio</Text>
            </TouchableOpacity>
          </View>
        </>
      );
    }

    return (
      <TouchableOpacity
        style={[styles.primaryButton, styles.whatsAppButton]}
        onPress={() => handleSend(appointment)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`Enviar a confirmação para ${appointment.clientName || 'cliente'} no WhatsApp`}
      >
        <Ionicons name="logo-whatsapp" size={20} color={colors.white} />
        <Text style={styles.primaryButtonText}>Enviar no WhatsApp</Text>
      </TouchableOpacity>
    );
  };

  const renderItem = ({ item }) => {
    const status = getConfirmationStatus(item);

    return (
      <View style={[styles.card, status === 'confirmed' && styles.cardConfirmed]}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTime}>{formatConfirmationTime(item.startAt)}</Text>
          <View style={[styles.statusBadge, { backgroundColor: STATUS_COLORS[status] }]}>
            <Text style={styles.statusBadgeText}>{STATUS_LABELS[status]}</Text>
          </View>
        </View>
        <Text style={styles.cardClient} numberOfLines={2}>{item.clientName || 'Cliente'}</Text>
        <Text style={styles.cardServices} numberOfLines={2}>
          {formatServiceList(getConfirmationServiceNames(item)) || 'Serviço'}
        </Text>
        {templates.length > 1 && status !== 'confirmed' && hasWhatsAppPhone(item.clientPhone) ? (
          <View style={styles.templateRow}>
            <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.darkGray} />
            <Text style={styles.templateText} numberOfLines={1}>
              Mensagem: <Text style={styles.templateName}>{getTemplateFor(item)?.name}</Text>
            </Text>
            <TouchableOpacity
              style={styles.templateChangeButton}
              onPress={() => openTemplatePicker(item)}
              disabled={busyId !== null || refreshing}
              accessibilityRole="button"
              accessibilityLabel={`Trocar a mensagem de ${item.clientName || 'cliente'}`}
            >
              <Text style={styles.linkButtonText}>Trocar</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {renderActions(item)}
      </View>
    );
  };

  const renderHeader = () => (
    <View>
      {visibleAppointments.length > 0 && (
        <Text style={styles.summaryText}>
          {summary.total === 1 ? '1 atendimento' : `${summary.total} atendimentos`}
          {' · '}
          {summary.sent === 1 ? '1 enviada' : `${summary.sent} enviadas`}
          {' · '}
          {summary.confirmed === 1 ? '1 confirmada' : `${summary.confirmed} confirmadas`}
        </Text>
      )}
      {visibleAppointments.length > 0 && (
        <Text style={styles.hintText}>
          Toque em “Enviar no WhatsApp”, mande a mensagem e volte para o BeautyApp.
        </Text>
      )}
    </View>
  );

  const renderEmpty = () => {
    if (loading) {
      return (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      );
    }

    if (loadError) {
      return (
        <View style={styles.centerState}>
          <Ionicons name="cloud-offline-outline" size={48} color={colors.lightGray} />
          <Text style={styles.emptyText}>{loadError}</Text>
          <TouchableOpacity
            style={[styles.primaryButton, styles.retryButton]}
            onPress={() => loadDay(day)}
            accessibilityRole="button"
          >
            <Text style={styles.primaryButtonText}>Tentar de novo</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={styles.centerState}>
        <Ionicons name="calendar-clear-outline" size={48} color={colors.lightGray} />
        <Text style={styles.emptyText}>Nenhum atendimento agendado neste dia.</Text>
        <Text style={styles.emptyHint}>Use as setas para ver outro dia.</Text>
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: topPadding }]}>
      <View style={styles.headerRow}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Voltar para a Agenda"
        >
          <Ionicons name="chevron-back" size={24} color={colors.primary} />
          <Text style={styles.backButtonText}>Agenda</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.title}>Confirmar atendimentos</Text>

      <View style={styles.dayBar}>
        <TouchableOpacity
          style={[styles.roundButton, !canGoToPreviousDay && styles.roundButtonDisabled]}
          onPress={() => setDay((current) => addLocalDays(current, -1))}
          disabled={!canGoToPreviousDay}
          accessibilityRole="button"
          accessibilityLabel="Dia anterior"
        >
          <Ionicons name="chevron-back" size={22} color={colors.primary} />
        </TouchableOpacity>
        <View style={styles.dayLabelArea}>
          <Ionicons name="calendar-outline" size={18} color={colors.primary} />
          <Text style={styles.dayLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {getDayLabel(day, todayRef.current)}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.roundButton, isSaving && styles.roundButtonDisabled]}
          onPress={() => setDay((current) => addLocalDays(current, 1))}
          disabled={isSaving}
          accessibilityRole="button"
          accessibilityLabel="Próximo dia"
        >
          <Ionicons name="chevron-forward" size={22} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={visibleAppointments}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={renderEmpty}
        extraData={{ busyId, refreshing, chosenTemplateIds, templates }}
        contentContainerStyle={[styles.listContent, { paddingBottom: 24 + insets.bottom }]}
        refreshControl={isSaving ? undefined : (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadDay(day, { pullToRefresh: true })}
          />
        )}
      />

      {/* Escolher outra mensagem para uma cliente. Vale so nesta tela. */}
      <Modal
        visible={templatePicker.visible}
        transparent
        animationType="fade"
        onRequestClose={closeTemplatePicker}
      >
        <View style={styles.pickerOverlay}>
          <View style={[styles.pickerSheet, { paddingBottom: 16 + insets.bottom }]}>
            <Text style={styles.pickerTitle}>
              Mensagem para {templatePickerFor?.clientName || 'a cliente'}
            </Text>
            <ScrollView style={styles.pickerList}>

            {templatePickerFor ? templates.map((template) => {
              const isSelected = getTemplateFor(templatePickerFor)?.id === template.id;

              return (
                <TouchableOpacity
                  key={template.id}
                  style={[styles.pickerOption, isSelected && styles.pickerOptionSelected]}
                  onPress={() => {
                    setChosenTemplateIds((current) => ({ ...current, [templatePickerFor.id]: template.id }));
                    closeTemplatePicker();
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected }}
                  accessibilityLabel={`Mensagem ${template.name}`}
                >
                  <Ionicons
                    name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                    size={22}
                    color={colors.primary}
                  />
                  <View style={styles.pickerOptionText}>
                    <Text style={styles.pickerOptionName}>{template.name}</Text>
                    <Text style={styles.pickerOptionPreview} numberOfLines={2}>
                      {fillConfirmationMessage(template.text, templatePickerFor)}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            }) : null}

            </ScrollView>
            <TouchableOpacity
              style={styles.pickerCancel}
              onPress={closeTemplatePicker}
              accessibilityRole="button"
            >
              <Text style={styles.linkButtonText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 12,
    marginLeft: -6,
  },
  backButtonText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  title: {
    fontSize: 26,
    fontWeight: 'bold',
    color: colors.text,
    marginTop: 4,
    marginBottom: 12,
  },
  // Mesmo desenho da barra de periodo do Financeiro.
  dayBar: {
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
  dayLabelArea: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dayLabel: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  listContent: {
    flexGrow: 1,
  },
  summaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  hintText: {
    marginTop: 4,
    marginBottom: 10,
    fontSize: 13,
    lineHeight: 18,
    color: colors.darkGray,
  },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
  },
  cardConfirmed: {
    borderColor: CONFIRM_GREEN,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTime: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusBadgeText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  cardClient: {
    marginTop: 6,
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  cardServices: {
    marginTop: 2,
    fontSize: 14,
    lineHeight: 19,
    color: colors.darkGray,
  },
  primaryButton: {
    marginTop: 12,
    minHeight: 48,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  whatsAppButton: {
    backgroundColor: CONFIRM_GREEN,
  },
  confirmButton: {
    backgroundColor: CONFIRM_GREEN,
  },
  fixButton: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  fixButtonText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  retryButton: {
    alignSelf: 'stretch',
    backgroundColor: colors.primary,
  },
  primaryButtonText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryRow: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 16,
  },
  // Menor que o botao principal, mas com 44pt de toque.
  linkButton: {
    minHeight: 44,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  linkButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  templateRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  templateText: {
    flex: 1,
    fontSize: 13,
    color: colors.darkGray,
  },
  templateName: {
    fontWeight: '700',
    color: colors.text,
  },
  templateChangeButton: {
    minHeight: 44,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  pickerSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 16,
    paddingHorizontal: 16,
  },
  pickerTitle: {
    marginBottom: 10,
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  pickerList: {
    maxHeight: 360,
  },
  pickerOption: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
  },
  pickerOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(165, 133, 102, 0.08)',
  },
  pickerOptionText: {
    flex: 1,
  },
  pickerOptionName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  pickerOptionPreview: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
    color: colors.darkGray,
  },
  pickerCancel: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noPhoneRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noPhoneText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  busyRow: {
    marginTop: 12,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 10,
  },
  emptyText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  emptyHint: {
    fontSize: 13,
    color: colors.darkGray,
    textAlign: 'center',
  },
});

export default ConfirmAppointmentsScreen;
