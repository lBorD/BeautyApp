import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import colors from '../../constants/colors';
import useCurrencyInput from '../../hooks/useCurrencyInput';
import { formatCurrency } from '../../utils/currency';
import {
  calculateDiscountAmount,
  calculateDiscountedTotal,
  formatPercentInput,
  getDiscountError,
  parsePercentInput,
  sanitizePercentInput,
} from './appointmentPricing';

const DISCOUNT_TYPE_OPTIONS = [
  { type: 'percent', label: '%' },
  { type: 'amount', label: 'R$' },
];

// Desconto do atendimento, aberto no proprio modal: escolhe % ou R$, digita o
// valor e ve na hora quanto fica. `discount` e `{ type, value }` ou null.
const DiscountEditor = ({ discount, subtotal, onChange, onRemove }) => {
  const [type, setType] = useState(discount?.type ?? 'percent');
  const [percentText, setPercentText] = useState(
    discount?.type === 'percent' ? formatPercentInput(discount.value) : '',
  );
  // Forca o campo de R$ a voltar para "0,00" quando troca o tipo.
  const [amountSyncToken, setAmountSyncToken] = useState(0);

  const amountInput = useCurrencyInput({
    value: discount?.type === 'amount' ? discount.value : 0,
    syncToken: amountSyncToken,
    onChangeValue: (amount) => onChange(amount > 0 ? { type: 'amount', value: amount } : null),
  });

  // Trocar o tipo comeca do zero: 10 % e R$ 10,00 sao coisas diferentes.
  const selectType = (nextType) => {
    if (nextType === type) {
      return;
    }

    setType(nextType);
    setPercentText('');
    setAmountSyncToken((token) => token + 1);
    onChange(null);
  };

  const handlePercentChange = (text) => {
    const cleanText = sanitizePercentInput(text);
    const value = parsePercentInput(cleanText);

    setPercentText(cleanText);
    onChange(value > 0 ? { type: 'percent', value } : null);
  };

  const discountAmount = calculateDiscountAmount(subtotal, discount);
  const total = calculateDiscountedTotal(subtotal, discount);
  const error = getDiscountError(subtotal, discount);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Desconto</Text>
        <TouchableOpacity
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel="Remover desconto"
          hitSlop={{ top: 6, right: 6, bottom: 6, left: 6 }}
        >
          <Text style={styles.removeText}>remover desconto</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.inputRow}>
        <View style={styles.typeToggle}>
          {DISCOUNT_TYPE_OPTIONS.map((option) => {
            const isActive = option.type === type;

            return (
              <TouchableOpacity
                key={option.type}
                style={[styles.typeOption, isActive && styles.typeOptionActive]}
                onPress={() => selectType(option.type)}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={option.type === 'percent' ? 'Desconto em porcentagem' : 'Desconto em reais'}
              >
                <Text style={[styles.typeOptionText, isActive && styles.typeOptionTextActive]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {type === 'percent' ? (
          <View style={styles.valueField}>
            <TextInput
              style={styles.valueInput}
              value={percentText}
              onChangeText={handlePercentChange}
              keyboardType="decimal-pad"
              placeholder="0"
              autoFocus={!discount}
              maxLength={6}
              accessibilityLabel="Desconto em porcentagem"
            />
            <Text style={styles.valueAffix}>%</Text>
          </View>
        ) : (
          <View style={styles.valueField}>
            <Text style={styles.valueAffix}>R$</Text>
            <TextInput
              style={styles.valueInput}
              {...amountInput}
              keyboardType="decimal-pad"
              placeholder="0,00"
              autoFocus={!discount}
              autoCorrect={false}
              autoComplete="off"
              importantForAutofill="no"
              accessibilityLabel="Desconto em reais"
            />
          </View>
        )}
      </View>

      <Text style={styles.previewText}>
        Subtotal {formatCurrency(subtotal)}
        {'  ·  '}Desconto −{formatCurrency(discountAmount)}
        {'  ·  '}<Text style={styles.previewTotal}>Total {formatCurrency(total)}</Text>
      </Text>
      {Boolean(error) && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 10,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  removeText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  inputRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  typeToggle: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 8,
    overflow: 'hidden',
  },
  typeOption: {
    minWidth: 44,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    backgroundColor: colors.white,
  },
  typeOptionActive: {
    backgroundColor: colors.primary,
  },
  typeOptionText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  typeOptionTextActive: {
    color: colors.white,
  },
  valueField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.inputBackground,
  },
  valueInput: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    paddingVertical: 0,
  },
  valueAffix: {
    color: colors.darkGray,
    fontSize: 14,
    fontWeight: '700',
  },
  previewText: {
    marginTop: 10,
    color: colors.darkGray,
    fontSize: 12,
    lineHeight: 17,
  },
  previewTotal: {
    color: colors.text,
    fontWeight: '700',
  },
  errorText: {
    marginTop: 6,
    color: colors.error,
    fontSize: 12,
  },
});

export default DiscountEditor;
