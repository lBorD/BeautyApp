import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import colors from '../../constants/colors';
import useAccountSettings from '../../hooks/useAccountSettings';
import { changeAccountSetting } from '../../services/accountSettings';
import { isSessionExpiredError } from '../../services/sessionManager';
import {
  CONFIRMATION_FIELDS,
  CONFIRMATION_TEMPLATE_MAX_LENGTH,
  DEFAULT_CONFIRMATION_TEMPLATE,
  fillConfirmationMessage,
  resolveConfirmationTemplate,
  toStoredConfirmationTemplate,
} from '../calendar/whatsappConfirmation';

const TEMPLATE_KEY = 'whatsappConfirmationTemplate';

// Atendimento de exemplo da previa: amanha as 14h.
const buildPreviewAppointment = () => {
  const startAt = new Date();
  startAt.setDate(startAt.getDate() + 1);
  startAt.setHours(14, 0, 0, 0);

  return {
    clientName: 'Ana',
    startAt: startAt.toISOString(),
    services: [{ serviceName: 'Design de sobrancelha' }],
  };
};

// Letra ou numero colado no campo inserido vira "Oi,Ana"; o espaco evita isso.
const needsSpaceBefore = (text) => /[A-Za-zÀ-ÿ0-9!?.,:;)]$/.test(text);

// Mensagem da confirmacao pelo WhatsApp (#159). Fica logo abaixo do interruptor
// e so aparece com o recurso ligado.
//
// `disabled`: um interruptor dos opcionais esta salvando. `onSavingChange`
// avisa a secao enquanto a mensagem salva, para os interruptores esperarem: a
// API junta as preferencias lendo e gravando, e duas gravacoes ao mesmo tempo
// poderiam perder uma delas.
const ConfirmationMessageEditor = ({ disabled = false, onSavingChange }) => {
  const settings = useAccountSettings();
  const savedTemplate = resolveConfirmationTemplate(settings);
  const [draft, setDraft] = useState(savedTemplate);
  const [saving, setSaving] = useState(false);
  const selectionRef = useRef(null);
  // Vira true quando ela digita ou insere um campo. Enquanto for true, o
  // rascunho e dela: nem a leitura da API nem a volta de um salvamento que
  // falhou podem apagar o que ela escreveu.
  const editedRef = useRef(false);

  // A mensagem pode chegar da API depois de a tela abrir.
  useEffect(() => {
    if (!editedRef.current) {
      setDraft(savedTemplate);
    }
  }, [savedTemplate]);

  const previewAppointment = useMemo(buildPreviewAppointment, []);
  const preview = fillConfirmationMessage(draft, previewAppointment);
  const trimmedDraft = draft.trim();
  const isDirty = trimmedDraft !== savedTemplate.trim();
  const isDefault = trimmedDraft === DEFAULT_CONFIRMATION_TEMPLATE;
  const isLocked = saving || disabled;
  const canSave = isDirty && trimmedDraft.length > 0 && !isLocked;

  const handleChangeText = (text) => {
    editedRef.current = true;
    setDraft(text);
  };

  const insertField = (token) => {
    const selection = selectionRef.current;
    const start = selection ? selection.start : draft.length;
    const end = selection ? selection.end : draft.length;
    const before = draft.slice(0, start);
    const after = draft.slice(end);
    const inserted = `${needsSpaceBefore(before) ? ' ' : ''}${token}`;
    const next = `${before}${inserted}${after}`;

    if (next.length > CONFIRMATION_TEMPLATE_MAX_LENGTH) {
      Alert.alert('Mensagem cheia', `A mensagem pode ter até ${CONFIRMATION_TEMPLATE_MAX_LENGTH} letras.`);
      return;
    }

    const cursor = before.length + inserted.length;
    selectionRef.current = { start: cursor, end: cursor };
    handleChangeText(next);
  };

  const saveTemplate = async (text) => {
    if (isLocked) {
      return;
    }

    const stored = toStoredConfirmationTemplate(text);
    setSaving(true);
    onSavingChange?.(true);

    try {
      await changeAccountSetting(TEMPLATE_KEY, stored);
      editedRef.current = false;
      setDraft(stored || DEFAULT_CONFIRMATION_TEMPLATE);
    } catch (error) {
      // O rascunho continua o dela (editedRef), para tentar de novo sem
      // digitar tudo outra vez.
      if (!isSessionExpiredError(error)) {
        console.error('Erro ao salvar a mensagem de confirmação:', error.response?.data || error.message);
        Alert.alert('Erro', 'Não foi possível salvar a mensagem. Tente novamente.');
      }
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  const handleRestoreDefault = () => {
    Alert.alert(
      'Voltar ao texto padrão?',
      'A sua mensagem será trocada pela mensagem padrão do app.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Voltar ao padrão', onPress: () => saveTemplate(DEFAULT_CONFIRMATION_TEMPLATE) },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Mensagem de confirmação</Text>
      <TextInput
        style={styles.input}
        value={draft}
        onChangeText={handleChangeText}
        onSelectionChange={(event) => {
          selectionRef.current = event.nativeEvent.selection;
        }}
        multiline
        maxLength={CONFIRMATION_TEMPLATE_MAX_LENGTH}
        textAlignVertical="top"
        editable={!saving}
        placeholder="Escreva a mensagem que a cliente vai receber"
        placeholderTextColor={colors.placeholder}
        accessibilityLabel="Mensagem de confirmação"
      />

      <Text style={styles.fieldsLabel}>Toque para colocar na mensagem:</Text>
      <View style={styles.fieldsRow}>
        {CONFIRMATION_FIELDS.map((field) => (
          <TouchableOpacity
            key={field.token}
            style={styles.fieldButton}
            onPress={() => insertField(field.token)}
            disabled={isLocked}
            accessibilityRole="button"
            accessibilityLabel={`Inserir ${field.label}`}
          >
            <Text style={styles.fieldButtonText}>+ {field.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.previewLabel}>Como a cliente recebe:</Text>
      <View style={styles.previewBubble}>
        <Text style={styles.previewText}>{preview || ' '}</Text>
      </View>

      <TouchableOpacity
        style={[styles.saveButton, !canSave && styles.buttonDisabled]}
        onPress={() => saveTemplate(draft)}
        disabled={!canSave}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave }}
      >
        {saving
          ? <ActivityIndicator size="small" color={colors.white} />
          : <Text style={styles.saveButtonText}>{isDirty ? 'Salvar mensagem' : 'Mensagem salva'}</Text>}
      </TouchableOpacity>
      {isDirty && trimmedDraft.length === 0 && (
        <Text style={styles.warningText}>A mensagem não pode ficar vazia.</Text>
      )}

      {!isDefault && (
        <TouchableOpacity
          style={styles.restoreButton}
          onPress={handleRestoreDefault}
          disabled={isLocked}
          accessibilityRole="button"
        >
          <Text style={styles.restoreButtonText}>Voltar ao texto padrão</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
  },
  label: {
    marginBottom: 6,
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  input: {
    minHeight: 120,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.inputBackground,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
    lineHeight: 21,
    color: colors.text,
  },
  fieldsLabel: {
    marginTop: 10,
    marginBottom: 6,
    fontSize: 13,
    color: colors.darkGray,
  },
  fieldsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // 44pt de altura: alvo que a usuaria acerta sem mirar.
  fieldButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  previewLabel: {
    marginTop: 14,
    marginBottom: 6,
    fontSize: 13,
    color: colors.darkGray,
  },
  // Lembra o balao de mensagem enviada do WhatsApp.
  previewBubble: {
    alignSelf: 'flex-end',
    maxWidth: '92%',
    backgroundColor: '#DCF8C6',
    borderRadius: 10,
    borderTopRightRadius: 2,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  previewText: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.text,
  },
  saveButton: {
    marginTop: 14,
    minHeight: 48,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  saveButtonText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  warningText: {
    marginTop: 6,
    fontSize: 12,
    color: colors.error,
  },
  restoreButton: {
    marginTop: 6,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restoreButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});

export default ConfirmationMessageEditor;
