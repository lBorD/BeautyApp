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
import { changeAccountSetting, changeAccountSettings, refreshAccountSettings } from '../../services/accountSettings';
import { isSessionExpiredError } from '../../services/sessionManager';
import ConfirmationMessagesManager from './ConfirmationMessagesManager';
import CollapsibleSection from '../../components/CollapsibleSection';
import { FEATURE_GROUPS, getGroupSummary } from './optionalFeatureGroups';

// Um grupo por tela (#150): a dona acha o recurso pela tela onde ele aparece.
// Cada grupo e retratil e comeca fechado (#159), para a tela nao ficar cheia.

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
      if (key.startsWith('financeDisplay.')) {
        await changeAccountSettings({ financeDisplay: { [key.slice('financeDisplay.'.length)]: value } });
      } else {
        await changeAccountSetting(key, value);
      }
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
          {/* keepMounted: fechar o grupo nao pode apagar a mensagem que ela
              esta digitando e ainda nao salvou. */}
          <CollapsibleSection
            title={group.title}
            icon={group.icon}
            summary={getGroupSummary(group, settings)}
            keepMounted
          >
          <Text style={styles.groupHint}>{group.hint}</Text>

          {group.features.map((feature) => (
            <React.Fragment key={feature.key}>
              <View style={[
                styles.featureRow,
                (feature.key === 'financeDisplay.monthProgressSignals'
                  || feature.key === 'financeDisplay.monthProgressNetUpcoming') && styles.nestedFeatureRow,
              ]}>
                <View style={styles.featureText}>
                  <Text style={styles.featureTitle}>{feature.title}</Text>
                  <Text style={styles.featureDescription}>{feature.description}</Text>
                </View>
                <Switch
                  value={feature.key.startsWith('financeDisplay.')
                    ? settings.financeDisplay?.[feature.key.slice('financeDisplay.'.length)]
                    : settings[feature.key]}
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
                <ConfirmationMessagesManager
                  disabled={savingKey !== null && savingKey !== 'whatsappConfirmationTemplates'}
                  onSavingChange={(isSaving) => setSavingKey(isSaving ? 'whatsappConfirmationTemplates' : null)}
                />
              )}
            </React.Fragment>
          ))}
          </CollapsibleSection>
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
  // Cada grupo e uma faixa clara com o nome da tela, que abre ao tocar
  // (CollapsibleSection).
  group: {
    marginTop: 12,
  },
  groupHint: {
    marginTop: 10,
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
  nestedFeatureRow: {
    marginLeft: 14,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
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
