import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import colors from '../../constants/colors';
import {
  CONFIRMATION_FIELDS,
  CONFIRMATION_TEMPLATE_MAX_LENGTH,
  CONFIRMATION_TEMPLATE_NAME_MAX_LENGTH,
  fillConfirmationMessage,
  getDefaultTextForUse,
  getTemplateUseOptions,
} from '../calendar/whatsappConfirmation';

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

// Edicao de UMA mensagem de confirmacao (#159), numa tela por cima de
// Configuracoes: nome, para que serve, texto com os campos e previa. Nada e
// gravado ate ela tocar em "Salvar".
const ConfirmationMessageEditor = ({
  visible,
  template,
  saving = false,
  canDelete = false,
  homeServiceEnabled = false,
  onCancel,
  onSave,
  onDelete,
}) => {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [use, setUse] = useState(null);
  const selectionRef = useRef(null);
  const previewAppointment = useMemo(buildPreviewAppointment, []);

  useEffect(() => {
    if (visible && template) {
      setName(template.name || '');
      setText(template.text || '');
      setUse(template.use ?? null);
      selectionRef.current = null;
    }
  }, [visible, template]);

  if (!template) {
    return null;
  }

  const isDefaultTemplate = template.use === 'default';
  const isDirty = name !== (template.name || '') || text !== (template.text || '') || use !== (template.use ?? null);
  const defaultText = getDefaultTextForUse(use);
  const useOptions = getTemplateUseOptions({ homeServiceEnabled, currentUse: template.use ?? null });
  const preview = fillConfirmationMessage(text, previewAppointment);

  const insertField = (token) => {
    const selection = selectionRef.current;
    const start = selection ? selection.start : text.length;
    const end = selection ? selection.end : text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const inserted = `${needsSpaceBefore(before) ? ' ' : ''}${token}`;
    const next = `${before}${inserted}${after}`;

    if (next.length > CONFIRMATION_TEMPLATE_MAX_LENGTH) {
      Alert.alert('Mensagem cheia', `A mensagem pode ter até ${CONFIRMATION_TEMPLATE_MAX_LENGTH} letras.`);
      return;
    }

    const cursor = before.length + inserted.length;
    selectionRef.current = { start: cursor, end: cursor };
    setText(next);
  };

  const handleCancel = () => {
    // Enquanto salva, nem o "voltar" do Android fecha: se o salvamento falhar,
    // o texto dela ainda esta aqui para tentar de novo.
    if (saving) {
      return;
    }

    if (!isDirty) {
      onCancel();
      return;
    }

    Alert.alert('Sair sem salvar?', 'O que você mudou nesta mensagem será perdido.', [
      { text: 'Continuar editando', style: 'cancel' },
      { text: 'Sair sem salvar', style: 'destructive', onPress: onCancel },
    ]);
  };

  const handleRestoreDefault = () => {
    Alert.alert('Voltar ao texto padrão?', 'O texto desta mensagem será trocado pelo texto padrão do app.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Voltar ao padrão', onPress: () => setText(defaultText) },
    ]);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleCancel}>
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={handleCancel}
            disabled={saving}
            accessibilityRole="button"
          >
            <Text style={styles.headerCancel}>Cancelar</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {template.isNew ? 'Nova mensagem' : 'Editar mensagem'}
          </Text>
          {/* No topo, como nos ajustes do celular: fica sempre a vista, mesmo
              com o teclado aberto e o formulario comprido. */}
          <TouchableOpacity
            style={[styles.headerButton, styles.headerSaveButton]}
            onPress={() => onSave({ id: template.id, name, text, use })}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Salvar mensagem"
          >
            {saving
              ? <ActivityIndicator size="small" color={colors.primary} />
              : <Text style={styles.headerSave}>Salvar</Text>}
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          <Text style={styles.label}>Nome da mensagem</Text>
          <TextInput
            style={styles.nameInput}
            value={name}
            onChangeText={setName}
            maxLength={CONFIRMATION_TEMPLATE_NAME_MAX_LENGTH}
            placeholder="Ex.: Studio, Domicílio, Lash"
            placeholderTextColor={colors.placeholder}
            editable={!saving}
            accessibilityLabel="Nome da mensagem"
          />

          <Text style={styles.label}>Usar para</Text>
          {isDefaultTemplate ? (
            <View style={styles.fixedUse}>
              <Ionicons name="star" size={16} color={colors.primary} />
              <Text style={styles.fixedUseText}>
                Todos os atendimentos. É a mensagem padrão; para trocar, escolha outra mensagem como a padrão.
              </Text>
            </View>
          ) : (
            <View accessibilityRole="radiogroup">
              {useOptions.map((option) => {
                const isSelected = use === option.use;

                return (
                  <TouchableOpacity
                    key={String(option.use)}
                    style={[styles.useOption, isSelected && styles.useOptionSelected]}
                    onPress={() => setUse(option.use)}
                    disabled={saving}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isSelected, disabled: saving }}
                    accessibilityLabel={option.label}
                    accessibilityHint={option.hint}
                  >
                    <Ionicons
                      name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                      size={22}
                      color={colors.primary}
                    />
                    <View style={styles.useOptionText}>
                      <Text style={styles.useOptionLabel}>{option.label}</Text>
                      <Text style={styles.useOptionHint}>{option.hint}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <Text style={styles.label}>Mensagem</Text>
          <TextInput
            style={styles.textInput}
            value={text}
            onChangeText={setText}
            onSelectionChange={(event) => {
              selectionRef.current = event.nativeEvent.selection;
            }}
            multiline
            maxLength={CONFIRMATION_TEMPLATE_MAX_LENGTH}
            textAlignVertical="top"
            editable={!saving}
            placeholder="Escreva a mensagem que a cliente vai receber"
            placeholderTextColor={colors.placeholder}
            accessibilityLabel="Texto da mensagem"
          />

          <Text style={styles.fieldsLabel}>Toque para colocar na mensagem:</Text>
          <View style={styles.fieldsRow}>
            {CONFIRMATION_FIELDS.map((field) => (
              <TouchableOpacity
                key={field.token}
                style={styles.fieldButton}
                onPress={() => insertField(field.token)}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel={`Inserir ${field.label}`}
              >
                <Text style={styles.fieldButtonText}>+ {field.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Como a cliente recebe:</Text>
          <View style={styles.previewBubble}>
            <Text style={styles.previewText}>{preview || ' '}</Text>
          </View>

          {defaultText && text.trim() !== defaultText ? (
            <TouchableOpacity
              style={styles.linkButton}
              onPress={handleRestoreDefault}
              disabled={saving}
              accessibilityRole="button"
            >
              <Text style={styles.linkButtonText}>Voltar ao texto padrão</Text>
            </TouchableOpacity>
          ) : null}

          {canDelete ? (
            <TouchableOpacity
              style={styles.linkButton}
              onPress={onDelete}
              disabled={saving}
              accessibilityRole="button"
            >
              <Text style={[styles.linkButtonText, styles.deleteText]}>Apagar esta mensagem</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerButton: {
    minWidth: 88,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  headerCancel: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  headerSaveButton: {
    alignItems: 'flex-end',
  },
  headerSave: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  content: {
    padding: 16,
  },
  label: {
    marginTop: 14,
    marginBottom: 6,
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  nameInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.inputBackground,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.text,
  },
  fixedUse: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: 8,
    backgroundColor: 'rgba(165, 133, 102, 0.12)',
  },
  fixedUseText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.text,
  },
  useOption: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.white,
  },
  useOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(165, 133, 102, 0.08)',
  },
  useOptionText: {
    flex: 1,
  },
  useOptionLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  useOptionHint: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
    color: colors.darkGray,
  },
  textInput: {
    minHeight: 140,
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
  linkButton: {
    marginTop: 14,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  deleteText: {
    color: colors.error,
  },
});

export default ConfirmationMessageEditor;
