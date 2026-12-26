import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import colors from '../../constants/colors';
import useCurrencyInput from '../../hooks/useCurrencyInput';

// Campo de repasse da auxiliar numa linha do agendamento (#122). Componente
// proprio porque cada ocorrencia precisa do seu buffer de digitos.
// Sem valor (null), o campo fica vazio com o placeholder: "R$ 0,00" escrito
// parecia preenchido e o salvar ainda dizia "Falta o repasse". Apagar tudo
// volta a null, para nao gravar R$ 0 sem ela perceber.
const PayoutInput = ({ value, onChangeValue, accessibilityLabel }) => {
  const inputProps = useCurrencyInput({
    value: value ?? null,
    onChangeValue,
    allowEmpty: true,
    clearOnFocusWhenZero: false,
  });

  return (
    <View style={styles.row}>
      <Text style={styles.prefix}>R$</Text>
      <TextInput
        style={styles.input}
        {...inputProps}
        keyboardType="decimal-pad"
        placeholder="0,00"
        autoCorrect={false}
        autoComplete="off"
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    minHeight: 44,
    minWidth: 120,
  },
  prefix: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.darkGray,
    marginRight: 4,
  },
  input: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    paddingVertical: 8,
  },
});

export default PayoutInput;
