import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import colors from '../../constants/colors';
import useAccountSettings from '../../hooks/useAccountSettings';
import { changeAccountSetting, refreshAccountSettings } from '../../services/accountSettings';
import { isSessionExpiredError } from '../../services/sessionManager';
import ConfirmationMessageEditor from './ConfirmationMessageEditor';

// Um grupo por tela (#150): a dona acha o recurso pela tela onde ele aparece.
// O icone e o mesmo da aba.
const FEATURE_GROUPS = [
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

// Com a duracao flexivel ligada, a dona escolhe como ajustar o tempo.
const DURATION_INPUT_OPTIONS = [
  { rulerEnabled: false, label: 'Só digitar' },
  { rulerEnabled: true, label: 'Digitar + régua' },
];

// Secao so da dona. Cada recurso desligado some do agendamento, para quem nao
// usa nao ter campo a mais na tela.
const OptionalFeaturesSection = () => {
  const settings = useAccountSettings();
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState(null);

  useEffect(() => {
    let isMounted = true;

    refreshAccountSettings()
      .catch((error) => {
        if (!isSessionExpiredError(error)) {
          console.error('Erro ao carregar recursos opcionais:', error.response?.data || error.message);
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const handleToggle = async (key, value) => {
    if (savingKey) {
      return;
    }

    setSavingKey(key);

    try {
      await changeAccountSetting(key, value);
    } catch (error) {
      if (!isSessionExpiredError(error)) {
        console.error('Erro ao salvar recurso opcional:', error.response?.data || error.message);
        Alert.alert('Erro', 'Não foi possível salvar agora. Tente novamente.');
      }
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleRow}>
          <Ionicons name="options-outline" size={22} color={colors.primary} />
          <Text style={styles.sectionTitle}>Recursos opcionais</Text>
        </View>
        {(loading || savingKey !== null) && <ActivityIndicator size="small" color={colors.primary} />}
      </View>

      <Text style={styles.helperText}>
        Ligue só o que você usa no dia a dia.
      </Text>

      {FEATURE_GROUPS.map((group) => (
        <View key={group.key} style={styles.group}>
          <View style={styles.groupHeader} accessibilityRole="header">
            <Ionicons name={group.icon} size={16} color={colors.primary} />
            <Text style={styles.groupTitle}>{group.title}</Text>
          </View>
          <Text style={styles.groupHint}>{group.hint}</Text>

          {group.features.map((feature) => (
            <React.Fragment key={feature.key}>
              <View style={styles.featureRow}>
                <View style={styles.featureText}>
                  <Text style={styles.featureTitle}>{feature.title}</Text>
                  <Text style={styles.featureDescription}>{feature.description}</Text>
                </View>
                <Switch
                  value={settings[feature.key]}
                  onValueChange={(value) => handleToggle(feature.key, value)}
                  disabled={savingKey !== null}
                  trackColor={{ false: colors.lightGray, true: colors.primary }}
                  thumbColor={colors.white}
                  ios_backgroundColor={colors.lightGray}
                  accessibilityLabel={`${feature.title}, ${group.title}`}
                  accessibilityHint={feature.description}
                />
              </View>

              {feature.key === 'flexibleDurationEnabled' && settings.flexibleDurationEnabled && (
                <View style={styles.choiceBlock}>
                  <Text style={styles.choiceLabel}>Como ajustar o tempo</Text>
                  <View style={styles.choiceToggle} accessibilityRole="radiogroup">
                    {DURATION_INPUT_OPTIONS.map((option) => {
                      const isActive = settings.durationRulerEnabled === option.rulerEnabled;

                      return (
                        <TouchableOpacity
                          key={option.label}
                          style={[styles.choiceOption, isActive && styles.choiceOptionActive]}
                          onPress={() => {
                            if (!isActive) {
                              handleToggle('durationRulerEnabled', option.rulerEnabled);
                            }
                          }}
                          disabled={savingKey !== null}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: isActive, disabled: savingKey !== null }}
                          accessibilityLabel={option.label}
                        >
                          <Text style={[styles.choiceOptionText, isActive && styles.choiceOptionTextActive]}>
                            {option.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {feature.key === 'whatsappConfirmationEnabled' && settings.whatsappConfirmationEnabled && (
                <ConfirmationMessageEditor
                  disabled={savingKey !== null && savingKey !== 'whatsappConfirmationTemplate'}
                  onSavingChange={(isSaving) => setSavingKey(isSaving ? 'whatsappConfirmationTemplate' : null)}
                />
              )}
            </React.Fragment>
          ))}
        </View>
      ))}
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
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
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
  // Cada grupo abre com o nome da tela numa faixa clara, para separar Agenda
  // de Financeiro sem precisar ler as descricoes.
  group: {
    marginTop: 18,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: 'rgba(165, 133, 102, 0.12)',
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  groupHint: {
    marginTop: 6,
    fontSize: 12,
    lineHeight: 16,
    color: colors.darkGray,
  },
  featureRow: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  featureText: {
    flexShrink: 1,
  },
  featureTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  featureDescription: {
    marginTop: 2,
    fontSize: 13,
    lineHeight: 18,
    color: colors.darkGray,
  },
  choiceBlock: {
    marginTop: 10,
  },
  choiceLabel: {
    marginBottom: 6,
    fontSize: 13,
    color: colors.darkGray,
  },
  choiceToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 8,
    overflow: 'hidden',
  },
  choiceOption: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    backgroundColor: colors.white,
  },
  choiceOptionActive: {
    backgroundColor: colors.primary,
  },
  choiceOptionText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  choiceOptionTextActive: {
    color: colors.white,
  },
});

export default OptionalFeaturesSection;
