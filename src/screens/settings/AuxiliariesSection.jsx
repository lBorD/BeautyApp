import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import colors from '../../constants/colors';
import {
  createProfessional,
  deleteProfessional,
  listProfessionals,
  updateProfessional,
} from '../../services/private/professionalAPI';

const getApiError = (error, fallback) => error.response?.data?.error || fallback;

// Secao so da dona (#122): quem ajuda em parte do atendimento e recebe um
// repasse. So o nome: o valor do repasse e escolhido no agendamento, e o app
// lembra o ultimo usado. Sem auxiliar cadastrada, o agendamento fica igual.
const AuxiliariesSection = () => {
  const [auxiliaries, setAuxiliaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadAuxiliaries = async () => {
    setLoading(true);
    setLoadError('');

    try {
      setAuxiliaries(await listProfessionals());
    } catch (error) {
      console.error('Erro ao carregar auxiliares:', error.response?.data || error.message);
      setLoadError('Não foi possível carregar as auxiliares.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAuxiliaries();
  }, []);

  const closeAddForm = () => {
    setIsAdding(false);
    setNewName('');
    setFormError('');
  };

  const handleCreate = async () => {
    const name = newName.trim();

    if (saving) {
      return;
    }

    if (!name) {
      setFormError('Digite o nome da auxiliar.');
      return;
    }

    setSaving(true);
    setFormError('');

    try {
      const created = await createProfessional({ name });
      setAuxiliaries((current) => [...current, created]
        .sort((first, second) => first.name.localeCompare(second.name, 'pt-BR')));
      closeAddForm();
    } catch (error) {
      console.error('Erro ao cadastrar auxiliar:', error.response?.data || error.message);
      setFormError(getApiError(error, 'Não foi possível cadastrar agora.'));
    } finally {
      setSaving(false);
    }
  };

  const startRename = (auxiliary) => {
    setRenamingId(auxiliary.id);
    setRenameValue(auxiliary.name);
  };

  const handleRename = async (auxiliary) => {
    const name = renameValue.trim();
    if (!name || name === auxiliary.name) {
      setRenamingId(null);
      return;
    }

    setBusyId(auxiliary.id);

    try {
      const updated = await updateProfessional(auxiliary.id, { name });
      setAuxiliaries((current) => current.map((item) => (
        item.id === auxiliary.id ? { ...item, name: updated.name } : item
      )));
      setRenamingId(null);
    } catch (error) {
      console.error('Erro ao renomear auxiliar:', error.response?.data || error.message);
      Alert.alert('Erro', getApiError(error, 'Não foi possível renomear agora.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = (auxiliary) => {
    Alert.alert(
      'Remover auxiliar',
      `${auxiliary.name} sai da lista e não aparece mais nos agendamentos novos. Os atendimentos que ela já fez continuam com o nome dela e no Financeiro.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: async () => {
            setBusyId(auxiliary.id);
            try {
              await deleteProfessional(auxiliary.id);
              setAuxiliaries((current) => current.filter((item) => item.id !== auxiliary.id));
            } catch (error) {
              console.error('Erro ao remover auxiliar:', error.response?.data || error.message);
              Alert.alert('Erro', getApiError(error, 'Não foi possível remover agora.'));
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const renderAuxiliary = (auxiliary) => {
    const isBusy = busyId === auxiliary.id;

    if (renamingId === auxiliary.id) {
      return (
        <View key={auxiliary.id} style={styles.row}>
          <TextInput
            style={styles.input}
            value={renameValue}
            onChangeText={setRenameValue}
            placeholder="Nome"
            placeholderTextColor={colors.placeholder}
            autoFocus
            maxLength={80}
          />
          <View style={styles.inlineActions}>
            <TouchableOpacity style={styles.linkTouch} accessibilityRole="button" onPress={() => setRenamingId(null)} disabled={isBusy}>
              <Text style={styles.linkMuted}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.linkTouch} accessibilityRole="button" onPress={() => handleRename(auxiliary)} disabled={isBusy}>
              <Text style={styles.link}>{isBusy ? 'Salvando...' : 'Salvar'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return (
      <View key={auxiliary.id} style={[styles.row, styles.rowInline]}>
        <Text style={styles.name} numberOfLines={1}>{auxiliary.name}</Text>
        <View style={styles.rowActions}>
          <TouchableOpacity style={styles.linkTouch} accessibilityRole="button" onPress={() => startRename(auxiliary)} disabled={isBusy}>
            <Text style={styles.link}>Renomear</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkTouch} accessibilityRole="button" onPress={() => handleRemove(auxiliary)} disabled={isBusy}>
            <Text style={styles.linkDanger}>Remover</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.section}>
      <View style={styles.sectionTitleRow}>
        <Ionicons name="hand-left-outline" size={22} color={colors.primary} />
        <Text style={styles.sectionTitle}>Auxiliares</Text>
      </View>
      <Text style={styles.helperText}>
        Quem faz parte do atendimento com você, como o penteado. No agendamento você escolhe quem faz cada procedimento e quanto repassar para ela. O Financeiro mostra o que é seu e o que é dela.
      </Text>

      {loading && <ActivityIndicator style={styles.loader} size="small" color={colors.primary} />}
      {!loading && Boolean(loadError) && (
        <TouchableOpacity style={styles.linkTouch} accessibilityRole="button" onPress={loadAuxiliaries}>
          <Text style={styles.errorText}>{loadError} Tocar para tentar de novo.</Text>
        </TouchableOpacity>
      )}
      {!loading && !loadError && auxiliaries.map(renderAuxiliary)}

      {isAdding ? (
        <View style={styles.inlineForm}>
          <TextInput
            style={styles.input}
            placeholder="Nome da auxiliar"
            placeholderTextColor={colors.placeholder}
            value={newName}
            onChangeText={setNewName}
            autoFocus
            maxLength={80}
          />
          {Boolean(formError) && <Text style={styles.errorText}>{formError}</Text>}
          <View style={styles.inlineActions}>
            <TouchableOpacity style={styles.linkTouch} accessibilityRole="button" onPress={closeAddForm} disabled={saving}>
              <Text style={styles.linkMuted}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.linkTouch} accessibilityRole="button" onPress={handleCreate} disabled={saving}>
              <Text style={styles.link}>{saving ? 'Salvando...' : 'Cadastrar'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={styles.addButton} onPress={() => setIsAdding(true)} disabled={loading}>
          <Ionicons name="add" size={18} color={colors.primary} />
          <Text style={styles.addButtonText}>Adicionar auxiliar</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  helperText: {
    marginTop: 8,
    color: colors.darkGray,
    fontSize: 13,
    lineHeight: 18,
  },
  loader: {
    marginTop: 14,
  },
  row: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  name: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  rowActions: {
    flexDirection: 'row',
    gap: 18,
  },
  inlineForm: {
    marginTop: 12,
    gap: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.inputBackground,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  inlineActions: {
    marginTop: 10,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 20,
  },
  // Alvo de 44pt: o texto sozinho tinha uns 30pt de altura.
  linkTouch: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  link: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 14,
    paddingVertical: 6,
  },
  linkMuted: {
    color: colors.darkGray,
    fontWeight: '600',
    fontSize: 14,
    paddingVertical: 6,
  },
  linkDanger: {
    color: colors.error,
    fontWeight: '700',
    fontSize: 14,
    paddingVertical: 6,
  },
  errorText: {
    marginTop: 8,
    color: colors.error,
    fontSize: 13,
  },
  addButton: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 12,
  },
  addButtonText: {
    color: colors.primary,
    fontWeight: '700',
  },
});

export default AuxiliariesSection;
