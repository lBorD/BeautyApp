import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import colors from '../../constants/colors';
import useAccountSettings from '../../hooks/useAccountSettings';
import { changeAccountSettings } from '../../services/accountSettings';
import { isSessionExpiredError } from '../../services/sessionManager';
import {
  MAX_CONFIRMATION_TEMPLATES,
  buildTemplatesChanges,
  createTemplateId,
  getTemplateUseLabel,
  removeTemplateFromList,
  resolveConfirmationTemplates,
  saveTemplateInList,
} from '../calendar/whatsappConfirmation';
import ConfirmationMessageEditor from './ConfirmationMessageEditor';

// Mensagens de confirmacao pelo WhatsApp (#159): comeca com uma, a padrao, e
// ela cria quantas quiser (ate 5), com o nome que quiser. Fica logo abaixo do
// interruptor e so aparece com o recurso ligado.
//
// `disabled`: um interruptor dos opcionais esta salvando. `onSavingChange`
// avisa a secao enquanto a lista salva, para os interruptores esperarem: a API
// junta as preferencias lendo e gravando, e duas gravacoes ao mesmo tempo
// poderiam perder uma delas.
const ConfirmationMessagesManager = ({ disabled = false, onSavingChange }) => {
  const settings = useAccountSettings();
  const templates = resolveConfirmationTemplates(settings);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const isLocked = disabled || saving;

  const persist = async (nextTemplates) => {
    setSaving(true);
    onSavingChange?.(true);

    try {
      await changeAccountSettings(buildTemplatesChanges(nextTemplates));
      return true;
    } catch (error) {
      if (!isSessionExpiredError(error)) {
        console.error('Erro ao salvar as mensagens de confirmação:', error.response?.data || error.message);
        Alert.alert('Erro', 'Não foi possível salvar agora. Tente novamente.');
      }
      return false;
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  const handleSave = async (draft) => {
    const { templates: nextTemplates, error } = saveTemplateInList(templates, draft);

    if (error) {
      Alert.alert('Mensagem', error);
      return;
    }

    if (await persist(nextTemplates)) {
      setEditing(null);
    }
  };

  const handleDelete = () => {
    const target = editing;

    Alert.alert('Apagar mensagem?', `A mensagem "${target.name}" será apagada.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar',
        style: 'destructive',
        onPress: async () => {
          const { templates: nextTemplates, error } = removeTemplateFromList(templates, target.id);

          if (error) {
            Alert.alert('Mensagem', error);
            return;
          }

          if (await persist(nextTemplates)) {
            setEditing(null);
          }
        },
      },
    ]);
  };

  const openNew = () => {
    setEditing({
      id: createTemplateId(templates),
      name: '',
      text: '',
      use: null,
      isNew: true,
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <Text style={styles.label}>Mensagens de confirmação</Text>
        {saving ? <ActivityIndicator size="small" color={colors.primary} /> : null}
      </View>
      <Text style={styles.helper}>
        A padrão vale para todos os atendimentos. Crie outras com o nome que quiser e escolha qual vai na hora de enviar.
      </Text>

      {templates.map((template) => (
        <TouchableOpacity
          key={template.id}
          style={styles.card}
          onPress={() => setEditing(template)}
          disabled={isLocked}
          accessibilityRole="button"
          accessibilityLabel={`Mensagem ${template.name}, ${getTemplateUseLabel(template.use)}. Toque para editar`}
        >
          <View style={styles.cardText}>
            <Text style={styles.cardName}>{template.name}</Text>
            <Text style={styles.cardUse}>{getTemplateUseLabel(template.use)}</Text>
            <Text style={styles.cardPreview} numberOfLines={2}>{template.text}</Text>
          </View>
          <View style={styles.editPill}>
            <Ionicons name="create-outline" size={16} color={colors.primary} />
            <Text style={styles.editPillText}>Editar</Text>
          </View>
        </TouchableOpacity>
      ))}

      {templates.length < MAX_CONFIRMATION_TEMPLATES ? (
        <TouchableOpacity
          style={styles.addButton}
          onPress={openNew}
          disabled={isLocked}
          accessibilityRole="button"
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <Text style={styles.addButtonText}>Nova mensagem</Text>
        </TouchableOpacity>
      ) : (
        <Text style={styles.helper}>Você já tem {MAX_CONFIRMATION_TEMPLATES} mensagens, o máximo.</Text>
      )}

      <ConfirmationMessageEditor
        visible={editing !== null}
        template={editing}
        saving={saving}
        canDelete={Boolean(editing && !editing.isNew && editing.use !== 'default')}
        homeServiceEnabled={settings.homeServiceEnabled}
        onCancel={() => setEditing(null)}
        onSave={handleSave}
        onDelete={handleDelete}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  helper: {
    marginTop: 4,
    marginBottom: 8,
    fontSize: 12,
    lineHeight: 16,
    color: colors.darkGray,
  },
  card: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.white,
  },
  cardText: {
    flex: 1,
  },
  cardName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  cardUse: {
    marginTop: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  cardPreview: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: colors.darkGray,
  },
  editPill: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  editPillText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  addButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    borderRadius: 8,
  },
  addButtonText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
});

export default ConfirmationMessagesManager;
